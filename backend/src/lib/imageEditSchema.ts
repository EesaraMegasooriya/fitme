import { z } from 'zod';

const unit = z.number().min(0).max(1);
export const imageEditSchema = z.object({
  rotate: z.union([z.literal(0), z.literal(90), z.literal(180), z.literal(270)]).default(0),
  flipH: z.boolean().default(false),
  flipV: z.boolean().default(false),
  crop: z.object({ x: unit, y: unit, width: unit.positive(), height: unit.positive() })
    .refine((c) => c.x + c.width <= 1.0001 && c.y + c.height <= 1.0001, 'Crop must stay inside the image')
    .nullish(),
});
