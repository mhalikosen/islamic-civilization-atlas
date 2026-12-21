import { useId } from 'react';
import '../../styles/analytics-choice.css';

const copy = {
  tr: {
    title: 'Analiz çerezleri',
    question: 'Atlas’ı geliştirmek için Google Analytics çerezleriyle bölüm ziyaretlerini, etkileşimleri ve cihaz türünü ölçmemize izin verir misiniz?',
    change: 'Tercihinizi Hakkında bölümünden değiştirebilirsiniz.',
    accept: 'Kabul et',
    decline: 'Reddet',
    pending: 'Seçim yapana kadar analiz kapalı.',
    granted: 'Analiz çerezlerine izin verdiniz.',
    denied: 'Analiz çerezlerini reddettiniz.',
  },
  en: {
    title: 'Analytics cookies',
    question: 'To improve the Atlas, may we use Google Analytics cookies to measure section visits, interactions and device types?',
    change: 'You can change your choice in About.',
    accept: 'Accept',
    decline: 'Decline',
    pending: 'Analytics is off until you choose.',
    granted: 'You accepted analytics cookies.',
    denied: 'You declined analytics cookies.',
  },
  ar: {
    title: 'ملفات تعريف الارتباط للتحليلات',
    question: 'هل تسمح لنا باستخدام ملفات تعريف الارتباط من Google Analytics لقياس زيارات الأقسام والتفاعلات وأنواع الأجهزة بهدف تحسين الأطلس؟',
    change: 'يمكنك تغيير اختيارك في قسم «حول».',
    accept: 'قبول',
    decline: 'رفض',
    pending: 'التحليلات متوقفة حتى تختار.',
    granted: 'وافقت على ملفات تعريف الارتباط للتحليلات.',
    denied: 'رفضت ملفات تعريف الارتباط للتحليلات.',
  },
};

export default function AnalyticsChoice({ lang, value, onChoice, inline = false }) {
  const descriptionId = useId();
  if (!inline && value != null) return null;

  const t = copy[lang] || copy.tr;
  return (
    <section
      className={`analytics-choice analytics-choice--${inline ? 'inline' : 'notice'}`}
      lang={lang}
      dir={lang === 'ar' ? 'rtl' : 'ltr'}
      aria-label={t.title}
    >
      <div className="analytics-choice__body">
        <div>
          {inline && <h3 className="analytics-choice__title">{t.title}</h3>}
          <p id={descriptionId}>{t.question}{!inline && <> {t.change}</>}</p>
          {inline && <p className="analytics-choice__status" role="status">{t[value] || t.pending}</p>}
        </div>
        <div className="analytics-choice__buttons" role="group" aria-label={t.title} aria-describedby={descriptionId}>
          {['denied', 'granted'].map(choice => (
            <button
              type="button"
              key={choice}
              data-consent={choice}
              aria-pressed={inline ? value === choice : undefined}
              onClick={() => onChoice(choice)}
            >
              {choice === 'granted' ? t.accept : t.decline}
            </button>
          ))}
        </div>
      </div>
    </section>
  );
}
