import { z } from "zod";

/** Every server validates the same body with the same Zod schema, so the work is equal. */
export const CreateUser = z.object({ name: z.string().min(1), email: z.email() });
export const port = Number(process.env.PORT ?? 4000);
export const ready = () => console.log(`ready ${port}`);
