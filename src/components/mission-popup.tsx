'use client';

import Image from 'next/image';
import { useEffect, useState, useSyncExternalStore } from 'react';
import { Icon, type IconName } from '@/components/icons';

// Shown once per browser session (i.e. each time the app is opened or after logging in).
const SESSION_KEY = 'gusa_mission_seen';
// Dispatched on window (by the header's help button) to show the popup again.
export const OPEN_MISSION_EVENT = 'gusa:open-mission';

const CORE_VALUES: { title: string; icon: IconName; tone: 'red' | 'green' | 'blue' }[] = [
  { title: 'Dụng tâm', icon: 'handHeart', tone: 'red' },
  { title: 'Cộng sinh', icon: 'users', tone: 'green' },
  { title: 'Học hỏi phát triển', icon: 'bookUp', tone: 'blue' },
];

const subscribe = () => () => {};

function hasSeenThisSession() {
  try {
    return window.sessionStorage.getItem(SESSION_KEY) === '1';
  } catch {
    return true;
  }
}

function rememberSeen() {
  try {
    window.sessionStorage.setItem(SESSION_KEY, '1');
  } catch {
    // Storage blocked: the popup simply closes for this page view.
  }
}

export default function MissionPopup() {
  const seen = useSyncExternalStore(subscribe, hasSeenThisSession, () => true);
  const [dismissed, setDismissed] = useState(false);
  const [reopened, setReopened] = useState(false);
  const open = reopened || (!seen && !dismissed);

  const close = () => {
    rememberSeen();
    setDismissed(true);
    setReopened(false);
  };

  useEffect(() => {
    const reopen = () => setReopened(true);
    window.addEventListener(OPEN_MISSION_EVENT, reopen);
    return () => window.removeEventListener(OPEN_MISSION_EVENT, reopen);
  }, []);

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      rememberSeen();
      setDismissed(true);
      setReopened(false);
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open]);

  if (!open) return null;

  return (
    <div className="mission-overlay" onClick={close}>
      <div className="mv-modal" role="dialog" aria-modal="true" aria-label="Sứ mệnh, tầm nhìn và giá trị cốt lõi của GUSA" onClick={(event) => event.stopPropagation()}>
        <svg className="mv-wave mv-wave-top" viewBox="0 0 400 120" preserveAspectRatio="none" aria-hidden="true">
          <path d="M150 0h250v70c-60-40-130 30-250-70z" />
          <path d="M230 0h170v40c-50-25-100 10-170-40z" />
        </svg>
        <svg className="mv-wave mv-wave-bottom" viewBox="0 0 400 120" preserveAspectRatio="none" aria-hidden="true">
          <path d="M0 50c90-40 200 30 400-10v80H0z" />
          <path d="M0 80c110-30 220 20 400-15v55H0z" />
        </svg>

        <button type="button" className="mv-close" onClick={close} aria-label="Đóng">×</button>

        <header className="mv-head">
          <Image src="/gusa-logo.png" alt="GUSA" width={64} height={64} className="mv-logo" priority />
          <span className="mv-dots" aria-hidden="true">{Array.from({ length: 9 }, (_, i) => <i key={i} />)}</span>
        </header>

        <section className="mv-card mv-red">
          <span className="mv-icon"><Icon name="target" size={40} /></span>
          <div>
            <h3 className="mv-pill">Sứ mệnh</h3>
            <p>Đồng hành cùng cộng đồng thời trang bền vững, mang đến sản phẩm linen chất lượng và kiến tạo cơ hội kinh doanh đáng tự hào.</p>
          </div>
        </section>

        <section className="mv-card mv-blue">
          <span className="mv-icon"><Icon name="binoculars" size={40} /></span>
          <div>
            <h3 className="mv-pill">Tầm nhìn</h3>
            <p>Đến năm 2035, trở thành nền tảng kết nối và phát triển hệ sinh thái thời trang bền vững hàng đầu Việt Nam.</p>
          </div>
        </section>

        <section className="mv-values">
          <h3 className="mv-pill mv-pill-lg"><Icon name="gem" size={22} /> Giá trị cốt lõi</h3>
          <div className="mv-values-grid">
            {CORE_VALUES.map((value) => (
              <div key={value.title} className={`mv-value mv-${value.tone}`}>
                <Icon name={value.icon} size={44} />
                <strong>{value.title}</strong>
                <i aria-hidden="true" />
              </div>
            ))}
          </div>
        </section>

        <button type="button" className="mv-start" onClick={close}>Bắt đầu làm việc</button>
      </div>
    </div>
  );
}
