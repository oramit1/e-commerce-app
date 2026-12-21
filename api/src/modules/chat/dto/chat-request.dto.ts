import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsIn,
  IsString,
  Length,
  Validate,
  ValidateNested,
  ValidatorConstraint,
  type ValidatorConstraintInterface,
} from 'class-validator';
import { trimString } from '../../products/dto/transforms.js';
import { MAX_HISTORY_MESSAGES, MAX_MESSAGE_CHARS } from '../chat.constants.js';

export const CHAT_ROLES = ['user', 'assistant'] as const;
export type ChatRole = (typeof CHAT_ROLES)[number];

/**
 * Only text from the user or the assistant. No tool or system roles, no tool results, no proposal
 * ids: history is untrusted and never drives an action (S8, S9). Extra fields → 400.
 */
export class ChatMessageDto {
  @IsIn(CHAT_ROLES)
  role!: ChatRole;

  @Transform(trimString)
  @IsString()
  @Length(1, MAX_MESSAGE_CHARS)
  content!: string;
}

@ValidatorConstraint({ name: 'lastMessageFromUser' })
class LastMessageFromUser implements ValidatorConstraintInterface {
  validate(messages: unknown): boolean {
    if (!Array.isArray(messages)) return false;
    const last: unknown = messages.at(-1);
    return (
      typeof last === 'object' &&
      last !== null &&
      (last as { role?: unknown }).role === 'user'
    );
  }

  defaultMessage(): string {
    return 'the last message must have role "user"';
  }
}

export class ChatRequestDto {
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(MAX_HISTORY_MESSAGES)
  @ValidateNested({ each: true })
  @Type(() => ChatMessageDto)
  @Validate(LastMessageFromUser)
  messages!: ChatMessageDto[];
}
