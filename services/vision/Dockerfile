FROM python:3.11-slim

ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1 TF_USE_LEGACY_KERAS=1
WORKDIR /app
RUN apt-get update && apt-get install -y --no-install-recommends libglib2.0-0 libgl1 && rm -rf /var/lib/apt/lists/*
COPY requirements.txt .
RUN pip install --no-cache-dir --index-url https://download.pytorch.org/whl/cpu torch==2.7.1+cpu \
    && pip install --no-cache-dir -r requirements.txt
COPY app.py .
RUN TF_USE_LEGACY_KERAS=1 python -c "from deepface import DeepFace; from deepface.modules import modeling; modeling.build_model(task='spoofing', model_name='Fasnet'); DeepFace.build_model('ArcFace')"
EXPOSE 8000
CMD ["uvicorn", "app:app", "--host", "0.0.0.0", "--port", "8000", "--workers", "1"]
