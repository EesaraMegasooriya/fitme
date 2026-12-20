'use client';

import { animate, motion, useInView, useMotionValue, useTransform, type HTMLMotionProps } from 'motion/react';
import { useEffect, useRef } from 'react';
import { fadeUp, stagger } from '@/lib/motion';

/** Fades content up when it enters the viewport (once). */
export function FadeIn({ delay = 0, ...rest }: HTMLMotionProps<'div'> & { delay?: number }) {
  return <motion.div variants={fadeUp} initial="hidden" whileInView="show" viewport={{ once: true, margin: '-40px' }} transition={{ delay }} {...rest} />;
}

/** Staggers its <StaggerItem> children. */
export function Stagger({ step = 0.05, delay = 0, ...rest }: HTMLMotionProps<'div'> & { step?: number; delay?: number }) {
  return <motion.div variants={stagger(step, delay)} initial="hidden" animate="show" {...rest} />;
}

export function StaggerItem(props: HTMLMotionProps<'div'>) {
  return <motion.div variants={fadeUp} {...props} />;
}

/** Counts up to a number when visible — used for dashboard statistics. */
export function AnimatedNumber({ value, className }: { value: number; className?: string }) {
  const ref = useRef<HTMLSpanElement>(null);
  const inView = useInView(ref, { once: true });
  const mv = useMotionValue(0);
  const rounded = useTransform(mv, (v) => Math.round(v).toLocaleString());
  useEffect(() => {
    if (!inView) return;
    const controls = animate(mv, value, { duration: 0.9, ease: [0.22, 1, 0.36, 1] });
    return () => controls.stop();
  }, [inView, value, mv]);
  return <motion.span ref={ref} className={className}>{rounded}</motion.span>;
}
