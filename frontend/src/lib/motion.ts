import type { Transition, Variants } from 'motion/react';

/**
 * FitMe motion system. One place for durations, easing and variants so every
 * surface moves the same way. MotionConfig reducedMotion="user" (see
 * Providers) turns transforms off for people who prefer reduced motion.
 */
export const ease = {
  out: [0.22, 1, 0.36, 1] as const,
  inOut: [0.65, 0, 0.35, 1] as const,
};

export const duration = { fast: 0.15, base: 0.24, slow: 0.4 };

export const spring = {
  soft: { type: 'spring', stiffness: 260, damping: 30 } satisfies Transition,
  snappy: { type: 'spring', stiffness: 420, damping: 32 } satisfies Transition,
  panel: { type: 'spring', stiffness: 340, damping: 34 } satisfies Transition,
};

export const page: Variants = {
  initial: { opacity: 0, y: 10 },
  animate: { opacity: 1, y: 0, transition: { duration: duration.slow, ease: ease.out } },
  exit: { opacity: 0, y: -6, transition: { duration: duration.fast, ease: ease.inOut } },
};

export const fadeUp: Variants = {
  hidden: { opacity: 0, y: 12 },
  show: { opacity: 1, y: 0, transition: { duration: duration.slow, ease: ease.out } },
};

export const fade: Variants = {
  hidden: { opacity: 0 },
  show: { opacity: 1, transition: { duration: duration.base } },
  exit: { opacity: 0, transition: { duration: duration.fast } },
};

export const stagger = (step = 0.05, delay = 0): Variants => ({
  hidden: {},
  show: { transition: { staggerChildren: step, delayChildren: delay } },
});

export const scaleIn: Variants = {
  hidden: { opacity: 0, scale: 0.96 },
  show: { opacity: 1, scale: 1, transition: spring.soft },
  exit: { opacity: 0, scale: 0.96, transition: { duration: duration.fast } },
};

export const modal: Variants = {
  hidden: { opacity: 0, y: 24, scale: 0.98 },
  show: { opacity: 1, y: 0, scale: 1, transition: spring.panel },
  exit: { opacity: 0, y: 16, scale: 0.98, transition: { duration: duration.fast } },
};

export const overlay: Variants = {
  hidden: { opacity: 0 },
  show: { opacity: 1, transition: { duration: duration.base } },
  exit: { opacity: 0, transition: { duration: duration.base } },
};

export const dropdown: Variants = {
  hidden: { opacity: 0, y: -6, scale: 0.98 },
  show: { opacity: 1, y: 0, scale: 1, transition: { duration: duration.fast, ease: ease.out } },
  exit: { opacity: 0, y: -4, transition: { duration: 0.1 } },
};

export const toastVariants: Variants = {
  hidden: { opacity: 0, y: 16, scale: 0.97 },
  show: { opacity: 1, y: 0, scale: 1, transition: spring.snappy },
  exit: { opacity: 0, x: 40, transition: { duration: duration.fast } },
};

/** Card hover: a gentle lift, used with whileHover="hover". */
export const cardHover = {
  rest: { y: 0 },
  hover: { y: -3, transition: spring.soft },
};

/** Garment entering/leaving a selection or canvas. */
export const garmentPop: Variants = {
  hidden: { opacity: 0, scale: 0.85 },
  show: { opacity: 1, scale: 1, transition: { type: 'spring', stiffness: 300, damping: 24 } },
  exit: { opacity: 0, scale: 0.8, transition: { duration: duration.fast } },
};

export const tap = { scale: 0.97 };
