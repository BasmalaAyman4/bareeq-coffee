import { useLayoutEffect, useRef, useState } from 'react';
import { gsap } from 'gsap';
import { ArrowDown, ArrowUpRight } from 'lucide-react';
import { useI18n } from '@/i18n/i18n-provider';
import Link from '@/router';
import { V60Grind } from './v60-grind';
import { V60Scene } from './v60-scene';

/** Native sticky choreography with a separately bounded live brewing layer. */
export function V60Story() {
  const root = useRef<HTMLElement>(null);
  const [chapter, setChapter] = useState(0);
  const [stage, setStage] = useState(0);
  // True only once the lazy 3D grind scene has rendered its first frames.
  const [grindLive, setGrindLive] = useState(false);
  const { isArabic } = useI18n();
  const copy = isArabic
    ? [
        [
          'من الحبة تبدأ الحكاية',
          'تفاصيل صغيرة.\nمذاق يستاهل.',
          'كل فنجان له بداية. ومع بريق، البداية دايمًا حبة بن مميزة.',
        ],
        [
          'على مهل، قطرة بقطرة',
          'سيب للمذاق\nوقته.',
          'طحنة، صبّة هادية، ولحظة تستمتع فيها برائحة القهوة. دي حكاية الـ V60.',
        ],
        [
          'خذ الحكاية معاك',
          'بريق،\nفي بيتك.',
          'لحظتك المفضلة ما تخلصش مع آخر رشفة. اكتشف بن بريق، وكمّل الحكاية بطريقتك.',
        ],
      ]
    : [
        [
          'IT BEGINS WITH A BEAN',
          'Small details.\nRemarkable coffee.',
          'Every cup has a beginning. At Bareeq, it starts with a beautiful coffee bean.',
        ],
        [
          'SLOWLY. DROP BY DROP.',
          'Give good coffee\na little time.',
          'The grind. The gentle pour. That first aroma. A little ritual we call V60.',
        ],
        [
          'TAKE THE RITUAL HOME',
          'A little Bareeq.\nAll yours.',
          'Your favourite moment doesn’t end with the last sip. Discover our coffee and make the next cup your own.',
        ],
      ];

  useLayoutEffect(() => {
    const el = root.current;
    if (!el) return;
    const media = gsap.matchMedia();
    media.add(
      '(prefers-reduced-motion: no-preference) and (min-height: 500px)',
      () => {
        el.classList.add('v60-motion');
        const q = gsap.utils.selector(el);
        let lastChapter = -1;
        let lastStage = -1;
        const tl = gsap.timeline({
          paused: true,
          defaults: { ease: 'none' },
          onUpdate() {
            const p = tl.progress();
            const step =
              p < 0.12
                ? 0
                : p < 0.24
                  ? 1
                  : p < 0.38
                    ? 2
                    : p < 0.56
                      ? 3
                      : p < 0.66
                        ? 4
                        : p < 0.8
                          ? 5
                          : 6;
            const next = step < 2 ? 0 : step < 6 ? 1 : 2;
            if (step !== lastStage) {
              lastStage = step;
              setStage(step);
            }
            if (next !== lastChapter) {
              lastChapter = next;
              setChapter(next);
            }
          },
        });
        tl.fromTo(
          q('.v60-scene'),
          { y: 45, autoAlpha: 0 },
          { y: 0, autoAlpha: 1, duration: 0.4 },
          0,
        )
          .to(q('.v60-scene'), { autoAlpha: 0, y: 25, duration: 0.3 }, 4.1)
          .fromTo(
            q('.v60-bag'),
            { y: 70, rotation: -12, autoAlpha: 0 },
            { y: 0, rotation: -5, autoAlpha: 1, duration: 0.65 },
            4.2,
          )
          .to(q('.v60-orbit'), { rotation: 35, duration: 5.5 }, 0)
          .to(q('.v60-progress span'), { scaleX: 1, duration: 5.5 }, 0);
        let frame = 0;
        let visible = false;
        const update = () => {
          frame = 0;
          const rect = el.getBoundingClientRect();
          const stageHeight =
            el.querySelector<HTMLElement>('.v60-stage')!.clientHeight;
          tl.progress(
            Math.max(
              0,
              Math.min(1, -rect.top / Math.max(1, rect.height - stageHeight)),
            ),
          );
        };
        const schedule = () => {
          if (visible && !frame) frame = requestAnimationFrame(update);
        };
        // Measure the actual position instead of caching offsets before the menu pins.
        const observer = new IntersectionObserver(
          ([entry]) => {
            visible = entry.isIntersecting;
            if (visible) schedule();
          },
          { rootMargin: '300px 0px' },
        );
        observer.observe(el);
        window.addEventListener('scroll', schedule, { passive: true });
        window.addEventListener('resize', schedule);
        update();
        return () => {
          observer.disconnect();
          window.removeEventListener('scroll', schedule);
          window.removeEventListener('resize', schedule);
          cancelAnimationFrame(frame);
          el.classList.remove('v60-motion');
        };
      },
    );
    return () => {
      media.revert();
    };
  }, []);

  const steps = isArabic
    ? ['الطحن', 'التفتّح', 'السكب', 'بريق']
    : ['Grind', 'Bloom', 'Pour', 'Bareeq'];
  // Stages 0-1 grind, 2-3 bloom, 4-5 pour, 6 the bean package.
  const step = stage <= 1 ? 0 : stage <= 3 ? 1 : stage <= 5 ? 2 : 3;
  const watermark = ['GRIND', 'BLOOM', 'POUR', 'BAREEQ'][step];

  return (
    <section
      ref={root}
      className="v60-story"
      data-chapter={chapter}
      data-grind={grindLive ? 'live' : 'off'}
      aria-label={isArabic ? 'رحلة قهوة بريق' : 'The Bareeq coffee ritual'}
    >
      <div className="v60-stage">
        <div className="v60-topline">
          <span>BAREEQ · {isArabic ? 'حكاية قهوة' : 'THE COFFEE RITUAL'}</span>
          <span dir="ltr">V60 / 0{step + 1}—04</span>
        </div>
        <div className="v60-layout">
          <div className="v60-copy">
            {copy.map(([eyebrow, title, body], i) => (
              <div key={i} className="v60-chapter" data-active={chapter === i}>
                <p className="v60-eyebrow">
                  <span dir="ltr">0{i + 1} /</span> {eyebrow}
                </p>
                <h2>{title}</h2>
                <p className="v60-description">{body}</p>
              </div>
            ))}
            <Link className="v60-shop" href="/menu?category=Coffee">
              {isArabic ? 'اكتشف قهوة بريق' : 'Discover Bareeq coffee'}
              <ArrowUpRight size={20} />
            </Link>
          </div>
          <div className="v60-art" aria-hidden="true">
            <span className="v60-type">
              {grindLive || chapter === 2
                ? watermark
                : chapter === 2
                  ? 'BAREEQ'
                  : 'V60'}
            </span>
            <div className="v60-orbit" />
            <div className="v60-ground" />
            <V60Grind stage={stage} sectionRef={root} onLive={setGrindLive} />
            <V60Scene stage={stage} />
            <img
              className="v60-bag"
              src="/assets/bareeq-beans-bag.webp"
              width="671"
              height="1000"
              alt=""
              loading="lazy"
              decoding="async"
            />
            <span className="v60-art-note">
              {isArabic ? 'تفاصيل تستحق التمهّل' : 'GOOD THINGS TAKE A MOMENT'}
            </span>
          </div>
        </div>
        <div className="v60-bottom">
          <span>
            <ArrowDown size={15} />
            {isArabic ? 'كمّل الحكاية مع التمرير' : 'SCROLL TO BREW THE STORY'}
          </span>
          <ol className="v60-rail" aria-label={isArabic ? 'الخطوات' : 'Steps'}>
            {steps.map((label, i) => (
              <li
                key={label}
                data-state={i < step ? 'done' : i === step ? 'active' : 'next'}
                aria-current={i === step ? 'step' : undefined}
              >
                <span dir="ltr">0{i + 1}</span>
                <b>{label}</b>
              </li>
            ))}
          </ol>
        </div>
        <div className="v60-progress" aria-hidden="true">
          <span />
        </div>
      </div>
    </section>
  );
}
