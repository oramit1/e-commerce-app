import { Transform, type TransformFnParams } from 'class-transformer';
import { IsEmail, MaxLength } from 'class-validator';
import { normalizeEmail } from '../../users/email.js';

/** RFC 5321 limit for a full address. */
const MAX_EMAIL_LENGTH = 254;

export class LoginDto {
  // Normalize before validating so a trailing space doesn't fail @IsEmail.
  @Transform(({ value }: TransformFnParams): unknown =>
    typeof value === 'string' ? normalizeEmail(value) : value,
  )
  @IsEmail()
  @MaxLength(MAX_EMAIL_LENGTH)
  email!: string;
}
