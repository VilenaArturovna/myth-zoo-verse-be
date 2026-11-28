import {
  Injectable,
  ConflictException,
  NotFoundException,
  BadRequestException,
} from '@nestjs/common';
import { Model } from 'objection';
import { randomUUID } from 'crypto';
import { checkFirstName, checkUsername } from '../domain/profile-names';
import { UpdateProfileDto } from './update-profile.dto';

export interface AvatarState {
  id: string;
  avatarKey?: string;
  avatarVersion: string;
  avatarCleanupKeys: string[];
}
@Injectable()
export class UserProfileRepository {
  async updateOwn(id: string, input: UpdateProfileDto) {
    const patch: Record<string, unknown> = {};
    if (input.firstName !== undefined)
      patch.firstName = checkFirstName(input.firstName);
    if (input.username !== undefined)
      patch.username = checkUsername(input.username);
    if (!Object.keys(patch).length)
      throw new BadRequestException('Укажите имя или никнейм');
    try {
      const rows = await Model.knex()('users')
        .where({ id })
        .update({ ...patch, updatedAt: Model.knex().fn.now() })
        .returning(['id', 'firstName', 'username']);
      if (!rows.length) throw new NotFoundException('Пользователь не найден');
      return rows[0];
    } catch (error) {
      if (
        (error.code === '23505' || error.nativeError?.code === '23505') &&
        patch.username !== undefined
      )
        throw new ConflictException('Этот никнейм уже занят');
      throw error;
    }
  }
  async avatarState(id: string): Promise<AvatarState> {
    const row = await Model.knex()('users')
      .select('id', 'avatarKey', 'avatarVersion', 'avatarCleanupKeys')
      .where({ id })
      .first();
    if (!row) throw new NotFoundException('Пользователь не найден');
    return row;
  }
  async swapAvatar(state: AvatarState, key: string | null): Promise<boolean> {
    const db = Model.knex();
    const changed = await db('users')
      .where({ id: state.id, avatarVersion: state.avatarVersion })
      .update({
        avatarKey: key,
        avatarVersion: randomUUID(),
        updatedAt: db.fn.now(),
        ...(state.avatarKey
          ? {
              avatarCleanupKeys: db.raw(
                'array_append("avatarCleanupKeys", ?)',
                [state.avatarKey],
              ),
            }
          : {}),
      });
    return changed === 1;
  }
  async enqueueUnused(id: string, key: string): Promise<void> {
    await Model.knex()('users')
      .where({ id })
      .whereRaw('"avatarKey" IS DISTINCT FROM ?', [key])
      .update({
        avatarCleanupKeys: Model.knex().raw(
          'array_append("avatarCleanupKeys", ?)',
          [key],
        ),
      });
  }
  async cleanupKeys(id: string): Promise<string[]> {
    const row = await this.avatarState(id);
    return [...new Set(row.avatarCleanupKeys)]
      .filter((k) => k !== row.avatarKey)
      .slice(0, 20);
  }
  async clearCleanupKey(id: string, key: string): Promise<void> {
    await Model.knex()('users')
      .where({ id })
      .whereRaw('"avatarKey" IS DISTINCT FROM ?', [key])
      .update({
        avatarCleanupKeys: Model.knex().raw(
          'array_remove("avatarCleanupKeys", ?)',
          [key],
        ),
      });
  }
}
