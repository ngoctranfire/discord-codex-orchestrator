import { v, type Validator } from "convex/values";

/** Build a Convex union-of-literals validator from a shared readonly tuple. */
export function literalUnion<T extends readonly string[]>(
	values: T,
): Validator<T[number]> {
	const members = values.map((value) => v.literal(value));
	// biome-ignore lint/suspicious/noExplicitAny: v.union needs a static tuple; safe by construction
	return (v.union as (...m: any[]) => any)(...members);
}
