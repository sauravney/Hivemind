import type { PublicUser, UpdateProfileRequest } from "@hivemind/contracts";
import type { Database } from "../db";
import { errors } from "../utils/errors";
import { toPublicUser } from "../utils/users.mapper";
import { usersRepository } from "../repositories/users.repository";

export function createUsersService({ db }: { db: Database }) {
  return {
    async getMe(userId: string): Promise<PublicUser> {
      const user = await usersRepository.findById(db, userId);
      if (!user) throw errors.unauthorized();
      return toPublicUser(user);
    },

    async updateProfile(userId: string, input: UpdateProfileRequest): Promise<PublicUser> {
      const user = await usersRepository.update(db, userId, { name: input.name });
      if (!user) throw errors.unauthorized();
      return toPublicUser(user);
    },
  };
}

export type UsersService = ReturnType<typeof createUsersService>;
