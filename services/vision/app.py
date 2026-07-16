import base64
import binascii
import os
from typing import Literal

# DeepFace 0.0.x builds its ArcFace graph with the legacy tf.keras API.
os.environ.setdefault("TF_USE_LEGACY_KERAS", "1")

import cv2
import mediapipe as mp
import numpy as np
from deepface import DeepFace
from fastapi import FastAPI, HTTPException
from pydantic import BaseModel, Field

app = FastAPI(title="Face Guard local vision engine")
mesh = mp.solutions.face_mesh.FaceMesh(
    static_image_mode=True,
    max_num_faces=2,
    refine_landmarks=True,
    min_detection_confidence=0.65,
)


class AnalyzeRequest(BaseModel):
    action: Literal["TURN_LEFT", "TURN_RIGHT", "BLINK", "SMILE"]
    frames: list[str] = Field(min_length=4, max_length=10)


def decode_frame(value: str) -> np.ndarray:
    encoded = value.split(",", 1)[-1]
    try:
        raw = base64.b64decode(encoded, validate=True)
    except (binascii.Error, ValueError) as error:
        raise HTTPException(400, "Invalid frame encoding") from error
    if len(raw) > 300_000:
        raise HTTPException(413, "Frame too large")
    image = cv2.imdecode(np.frombuffer(raw, np.uint8), cv2.IMREAD_COLOR)
    if image is None or image.shape[0] < 240 or image.shape[1] < 320:
        raise HTTPException(400, "Frame resolution too low")
    return image


def distance(a, b):
    return float(np.hypot(a.x - b.x, a.y - b.y))


def metrics(image: np.ndarray) -> dict:
    result = mesh.process(cv2.cvtColor(image, cv2.COLOR_BGR2RGB))
    faces = result.multi_face_landmarks or []
    if len(faces) != 1:
        raise HTTPException(422, "Exactly one face must be visible")
    p = faces[0].landmark
    eye_span = max(distance(p[33], p[263]), 1e-5)
    left_ear = (distance(p[159], p[145]) + distance(p[158], p[153])) / (2 * max(distance(p[33], p[133]), 1e-5))
    right_ear = (distance(p[386], p[374]) + distance(p[385], p[380])) / (2 * max(distance(p[362], p[263]), 1e-5))
    mouth_width = distance(p[61], p[291]) / eye_span
    mouth_open = distance(p[13], p[14]) / eye_span
    left_cheek = distance(p[1], p[234])
    right_cheek = distance(p[1], p[454])
    yaw = (right_cheek - left_cheek) / max(right_cheek + left_cheek, 1e-5)
    face_width = distance(p[234], p[454])
    quality = min(1.0, face_width / 0.34)
    return {"ear": (left_ear + right_ear) / 2, "smile": mouth_width + mouth_open * 0.4, "yaw": yaw, "quality": quality}


def action_passed(action: str, values: list[dict]) -> bool:
    if action == "TURN_LEFT":
        return max(abs(v["yaw"]) for v in values) > 0.06
    if action == "TURN_RIGHT":
        return max(abs(v["yaw"]) for v in values) > 0.06
    if action == "BLINK":
        ears = [v["ear"] for v in values]
        return min(ears) < 0.19 and max(ears) > 0.235
    smiles = [v["smile"] for v in values]
    return max(smiles) > 0.44


def spoof_check(images: list[np.ndarray]) -> tuple[bool, float]:
    scores = []
    decisions = []
    for index in sorted(set([0, len(images) // 2, len(images) - 1])):
        faces = DeepFace.extract_faces(
            img_path=images[index],
            detector_backend="mediapipe",
            enforce_detection=False,
            align=True,
            anti_spoofing=True,
        )
        if len(faces) != 1:
            return False, 0.0
        face = faces[0]
        decisions.append(bool(face.get("is_real", False)))
        scores.append(float(face.get("antispoof_score", 0.0)))
    return all(decisions), float(np.median(scores))


@app.get("/health")
def health():
    return {"ok": True, "engine": "deepface-arcface-mediapipe"}


def failed_result(reason: str):
    return {
        "passed": False,
        "isReal": False,
        "realScore": 0.0,
        "quality": 0.0,
        "embedding": [0.0] * 512,
        "reason": reason,
    }


@app.post("/analyze-step")
def analyze_step(payload: AnalyzeRequest):
    try:
        images = [decode_frame(frame) for frame in payload.frames]
    except HTTPException:
        return failed_result("face_not_clear")
    valid_images = []
    values = []
    for image in images:
        try:
            values.append(metrics(image))
            valid_images.append(image)
        except HTTPException:
            continue
    if len(valid_images) < 4:
        return failed_result("face_not_clear")
    images = valid_images
    passed = action_passed(payload.action, values)
    is_real, real_score = spoof_check(images)
    best_index = int(np.argmax([value["quality"] for value in values]))
    representations = None
    # A turn/blink sequence can contain one awkward crop. Try the highest
    # quality frames first, then fall back to OpenCV; never turn this into 500.
    for index in sorted(range(len(images)), key=lambda i: values[i]["quality"], reverse=True):
        for detector in ("mediapipe", "opencv"):
            try:
                candidate = DeepFace.represent(
                    img_path=images[index],
                    model_name="ArcFace",
                    detector_backend=detector,
                    enforce_detection=False,
                    align=True,
                    normalization="ArcFace",
                )
                if candidate:
                    representations = candidate
                    break
            except Exception:
                continue
        if representations:
            break
    if not representations:
        return failed_result("face_embedding_failed")
    if len(representations) != 1:
        return failed_result("multiple_faces_detected")
    reason = None
    if not passed:
        reason = "requested_action_not_detected"
    elif not is_real:
        reason = "spoof_suspected"
    return {
        "passed": passed,
        "isReal": is_real,
        "realScore": real_score,
        "quality": float(np.median([v["quality"] for v in values])),
        "embedding": representations[0]["embedding"],
        "reason": reason,
    }
