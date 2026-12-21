import { Injectable } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import type { JwtPayload } from '../../common/auth/auth-user.js';
import { UsersService } from '../users/users.service.js';
import { TokenResponse } from './dto/token.response.js';

@Injectable()
export class AuthService {
  constructor(
    private readonly usersService: UsersService,
    private readonly jwtService: JwtService,
  ) {}

  /** No password by design (architecture §1): an unknown email becomes a new CUSTOMER. */
  async login(email: string): Promise<TokenResponse> {
    const user = await this.usersService.findOrCreateByEmail(email);
    const payload: JwtPayload = {
      sub: user.id,
      email: user.email,
      role: user.role,
    };
    return new TokenResponse(await this.jwtService.signAsync(payload));
  }
}
