import { Injectable, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PassportStrategy } from '@nestjs/passport';
import { ExtractJwt, Strategy } from 'passport-jwt';
import { resolveJwtSecret } from '../../config/jwt-secret.util';
import { JwtPayload } from '../../modules/auth/auth.service';
import { normalizeUserRole } from '../../modules/auth/onboarding';
import { UsersRepository } from '../users/users.repository';

@Injectable()
export class JwtStrategy extends PassportStrategy(Strategy) {
  constructor(
    config: ConfigService,
    private readonly usersRepository: UsersRepository,
  ) {
    super({
      jwtFromRequest: ExtractJwt.fromExtractors([
        ExtractJwt.fromAuthHeaderAsBearerToken(),
        (req: { headers?: Record<string, string | string[] | undefined> }) => {
          const raw = req.headers?.['x-access-token'];
          return typeof raw === 'string' ? raw : null;
        },
        // Browser <img> cannot send Authorization. Accept query JWT ONLY on
        // avatar image routes — never on the rest of the API surface.
        (req: { url?: string; originalUrl?: string; query?: Record<string, unknown> }) => {
          const path = String(req.originalUrl ?? req.url ?? '');
          if (!/\/users\/[^/?]+\/avatar(?:\?|$)/.test(path)) {
            return null;
          }
          const token = req.query?.access_token;
          return typeof token === 'string' && token.trim() ? token.trim() : null;
        },
      ]),
      ignoreExpiration: false,
      secretOrKey: resolveJwtSecret(config),
    });
  }

  async validate(payload: JwtPayload): Promise<JwtPayload> {
    const row = await this.usersRepository.findById(payload.sub);
    if (!row) {
      throw new UnauthorizedException('User not found');
    }

    if (row.status === 'blocked') {
      throw new UnauthorizedException('Account is blocked');
    }

    const role = normalizeUserRole(row.role);

    return {
      sub: row.id,
      email: row.email,
      role: role ?? '',
    };
  }
}
