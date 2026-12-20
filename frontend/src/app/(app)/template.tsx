'use client';

import { motion } from 'motion/react';
import { page } from '@/lib/motion';

/** Re-mounts on every navigation, giving each route a soft entrance. */
export default function Template({ children }: { children: React.ReactNode }) {
  return <motion.div variants={page} initial="initial" animate="animate">{children}</motion.div>;
}
