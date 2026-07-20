import { useEffect, useRef, useState } from 'react';
import { Challenge, createChallenge, createEmployee, EvidenceStep, FaceAction, verifyChallenge } from './api';

const instructions: Record<FaceAction, { title: string; detail: string; glyph: string }> = {
  TURN_LEFT: { title: 'Boshingizni chapga buring', detail: 'Yuzingiz kamera ichida qolsin', glyph: '←' },
  TURN_RIGHT: { title: 'Boshingizni o‘ngga buring', detail: 'Sekin va tabiiy harakat qiling', glyph: '→' },
  BLINK: { title: 'Ko‘zingizni yumib oching', detail: 'Bir marta to‘liq kiprik qoqing', glyph: '◉' },
  SMILE: { title: 'Tabassum qiling', detail: 'Tabiiy kulimsirang', glyph: '⌣' },
};

type Mode = 'login' | 'enroll';

export function App() {
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const [mode, setMode] = useState<Mode>('login');
  const [employeeCode, setEmployeeCode] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [adminKey, setAdminKey] = useState('');
  const [challenge, setChallenge] = useState<Challenge | null>(null);
  const [stepIndex, setStepIndex] = useState(0);
  const [evidence, setEvidence] = useState<EvidenceStep[]>([]);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [success, setSuccess] = useState('');

  useEffect(() => () => streamRef.current?.getTracks().forEach((track) => track.stop()), []);

  async function startCamera() {
    if (!navigator.mediaDevices?.getUserMedia) throw new Error('Kamera faqat HTTPS yoki localhost orqali ishlaydi');
    const stream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: 'user', width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 30 } }, audio: false,
    });
    streamRef.current = stream;
    if (videoRef.current) { videoRef.current.srcObject = stream; await videoRef.current.play(); }
  }

  async function begin() {
    setBusy(true); setMessage(''); setSuccess('');
    try {
      if (mode === 'enroll') {
        if (!displayName.trim()) throw new Error('Xodim ismini kiriting');
        try { await createEmployee(employeeCode, displayName, adminKey); }
        catch (error) { if (!(error instanceof Error) || !error.message.includes('already exists')) throw error; }
      }
      const next = await createChallenge(employeeCode, mode, mode === 'enroll' ? adminKey : undefined);
      setChallenge(next); setStepIndex(0); setEvidence([]);
      await startCamera();
    } catch (error) { setMessage(error instanceof Error ? error.message : 'Xatolik yuz berdi'); }
    finally { setBusy(false); }
  }

  function frame(): string {
    const video = videoRef.current;
    if (!video || video.readyState < 2) throw new Error('Kamera hali tayyor emas');
    const canvas = document.createElement('canvas');
    canvas.width = 640; canvas.height = 480;
    const context = canvas.getContext('2d', { alpha: false })!;
    const sourceRatio = video.videoWidth / video.videoHeight;
    const targetRatio = canvas.width / canvas.height;
    let sx = 0, sy = 0, sw = video.videoWidth, sh = video.videoHeight;
    if (sourceRatio > targetRatio) { sw = video.videoHeight * targetRatio; sx = (video.videoWidth - sw) / 2; }
    else { sh = video.videoWidth / targetRatio; sy = (video.videoHeight - sh) / 2; }
    context.drawImage(video, sx, sy, sw, sh, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL('image/jpeg', 0.72);
  }

  async function captureStep() {
    if (!challenge) return;
    setBusy(true); setMessage('Harakat yozib olinmoqda…');
    try {
      const frames: string[] = [];
      for (let i = 0; i < 7; i++) {
        frames.push(frame());
        await new Promise((resolve) => window.setTimeout(resolve, 180));
      }
      const nextEvidence = [...evidence, { action: challenge.actions[stepIndex], frames }];
      setEvidence(nextEvidence);
      if (stepIndex + 1 < challenge.actions.length) {
        setStepIndex((value) => value + 1); setMessage('Yaxshi. Keyingi harakatga tayyorlaning.');
      } else {
        setMessage('Server tekshirmoqda…');
        const result = await verifyChallenge(challenge, nextEvidence);
        streamRef.current?.getTracks().forEach((track) => track.stop());
        setChallenge(null);
        setSuccess(result.enrolled ? 'Biometrik profil xavfsiz saqlandi.' : `Xush kelibsiz, ${result.employee?.displayName ?? ''}!`);
      }
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Tekshiruv amalga oshmadi');
      setChallenge(null); streamRef.current?.getTracks().forEach((track) => track.stop());
    } finally { setBusy(false); }
  }

  const action = challenge ? instructions[challenge.actions[stepIndex]] : null;
  return <main>
    <header><div className="brand"><span className="brand-mark">FG</span><span>FACE GUARD</span></div><span className="status"><i /> Local security</span></header>
    <section className="shell">
      <div className="intro">
        <span className="eyebrow">BIOMETRIK KIRISH</span>
        <h1>Yuzingiz — sizning<br/><em>kalitingiz.</em></h1>
        <p>Jonlilik tekshiruvi va shifrlangan biometrik profil bilan tezkor, xavfsiz autentifikatsiya.</p>
        <div className="privacy"><span>◇</span><div><strong>Rasmlar saqlanmaydi</strong><small>Kadrlar faqat tekshiruv vaqtida xotirada ishlatiladi.</small></div></div>
      </div>

      <div className="card">
        <>
          <div className="tabs"><button className={mode === 'login' ? 'active' : ''} onClick={() => setMode('login')}>Kirish</button><button className={mode === 'enroll' ? 'active' : ''} onClick={() => setMode('enroll')}>Ro‘yxatdan o‘tish</button></div>
          <h2>{mode === 'login' ? 'Hisobingizga kiring' : 'Xodimni ro‘yxatdan o‘tkazing'}</h2>
          <label>Xodim kodi<input value={employeeCode} onChange={(e) => setEmployeeCode(e.target.value)} placeholder="MASALAN: EMP-001" autoComplete="username" /></label>
          {mode === 'enroll' && <><label>To‘liq ism<input value={displayName} onChange={(e) => setDisplayName(e.target.value)} placeholder="Aziza Karimova" /></label><label>Administrator kaliti<input type="password" value={adminKey} onChange={(e) => setAdminKey(e.target.value)} autoComplete="off" /></label></>}
          <button className="primary" disabled={busy || employeeCode.length < 2} onClick={begin}>{busy ? 'Tayyorlanmoqda…' : mode === 'login' ? 'Kamerani ochish' : 'Ro‘yxatdan o‘tkazish'} <span>→</span></button>
        </>
        {message && <p className="message">{message}</p>}{success && <p className="success">✓ {success}</p>}
      </div>
    </section>
    {challenge && <div className="camera-modal-backdrop">
      <section className="camera-modal" role="dialog" aria-modal="true" aria-label="Yuzni tekshirish">
        <div className="window-bar">
          <div className="window-dots"><i/><i/><i/></div>
          <span>{mode === 'login' ? 'Face Guard — Kirish' : 'Face Guard — Enrollment'}</span>
          <small>{stepIndex + 1}/{challenge.actions.length}</small>
        </div>
        <div className="modal-content">
          <div className="progress">{challenge.actions.map((_, index) => <i key={index} className={index <= stepIndex ? 'done' : ''} />)}</div>
          <div className="camera"><video ref={videoRef} playsInline muted/><div className="oval"/><span className="rec">● LIVE</span></div>
          <div className="instruction"><span className="glyph">{action?.glyph}</span><div><h2>{action?.title}</h2><p>{action?.detail}</p></div></div>
          <button className="primary" disabled={busy} onClick={captureStep}>{busy ? 'Yozib olinmoqda…' : 'Harakatni bajarish'} <span>→</span></button>
          {message && <p className="message">{message}</p>}
        </div>
      </section>
    </div>}
    <footer>© 2026 Face Guard <span>Mahalliy AI · AES-256 · PostgreSQL</span></footer>
  </main>;
}
