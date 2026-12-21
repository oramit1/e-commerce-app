import type { ValidationError as ClassValidatorError } from 'class-validator';
import type { FieldError } from './app-error.js';

/** Flattens class-validator's tree into dotted paths, e.g. `items.0.quantity`. */
export function toFieldErrors(
  errors: ClassValidatorError[],
  parentPath = '',
): FieldError[] {
  return errors.flatMap((error) => {
    const field = parentPath
      ? `${parentPath}.${error.property}`
      : error.property;
    const own: FieldError[] = error.constraints
      ? [{ field, messages: Object.values(error.constraints) }]
      : [];
    return [...own, ...toFieldErrors(error.children ?? [], field)];
  });
}
