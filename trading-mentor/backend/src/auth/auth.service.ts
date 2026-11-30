import { ConflictException, ForbiddenException, Inject, Injectable, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import * as bcrypt from 'bcryptjs';
import { APP_CONFIG, AppConfig } from '../config/config';
import { DatabaseService } from '../db/database.service';

export const BCRYPT_COST = 12;
// Pre-computed hash used to equalise timing when the e-mail is unknown.
const DUMMY_HASH = bcrypt.hashSync('timing-equaliser-not-a-credential', BCRYPT_COST);

export interface PublicUser {
  id: string;
  email: string;
  displayName: string;
}

@Injectable()
export class AuthService {
  constructor(
    private readonly db: DatabaseService,
    private readonly jwt: JwtService,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  async register(email: string, password: string, displayName: string): Promise<{ user: PublicUser; token: string }> {
    if (!this.config.allowRegistration) throw new ForbiddenException('Registrace je vypnutá');
    const hash = await bcrypt.hash(password, BCRYPT_COST);
    try {
      const user = await this.db.tx(async (client) => {
        const res = await client.query<{ id: string; email: string; display_name: string }>(
          'INSERT INTO users (email, password_hash, display_name) VALUES ($1, $2, $3) RETURNING id, email, display_name',
          [email.trim(), hash, displayName.trim()],
        );
        await client.query('INSERT INTO user_settings (user_id) VALUES ($1)', [res.rows[0].id]);
        return res.rows[0];
      });
      const publicUser = { id: user.id, email: user.email, displayName: user.display_name };
      return { user: publicUser, token: await this.sign(publicUser) };
    } catch (err) {
      if ((err as { code?: string }).code === '23505') throw new ConflictException('Tento e-mail je již registrován');
      throw err;
    }
  }

  async login(email: string, password: string): Promise<{ user: PublicUser; token: string }> {
    const row = await this.db.one<{ id: string; email: string; display_name: string; password_hash: string }>(
      'SELECT id, email, display_name, password_hash FROM users WHERE lower(email) = lower($1)',
      [email.trim()],
    );
    const ok = await bcrypt.compare(password, row?.password_hash ?? DUMMY_HASH);
    if (!row || !ok) throw new UnauthorizedException('Nesprávný e-mail nebo heslo');
    await this.db.query('UPDATE users SET last_login_at = now() WHERE id = $1', [row.id]);
    const user = { id: row.id, email: row.email, displayName: row.display_name };
    return { user, token: await this.sign(user) };
  }

  async me(userId: string): Promise<PublicUser> {
    const row = await this.db.one<{ id: string; email: string; display_name: string }>(
      'SELECT id, email, display_name FROM users WHERE id = $1',
      [userId],
    );
    if (!row) throw new UnauthorizedException('Uživatel neexistuje');
    return { id: row.id, email: row.email, displayName: row.display_name };
  }

  private sign(user: PublicUser): Promise<string> {
    return this.jwt.signAsync({ sub: user.id, email: user.email }, { algorithm: 'HS256', expiresIn: this.config.jwtTtlSeconds });
  }
}
