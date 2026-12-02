import { Injectable } from "@nestjs/common";
import { emailMatchesDomain, type MeView, type Role } from "@campuspass/shared";
import { PrismaService, type Tx } from "../../infra/prisma.service.js";
import type { AuthUser } from "../../common/auth/auth-user.js";
import { AppError } from "../../common/errors/app-error.js";
import { CollegesService } from "../colleges/colleges.service.js";

const userWithRelations = {
  roleAssignments: { select: { role: true, collegeId: true } },
  college: true,
} as const;

/** Owns the `users` and `role_assignments` tables. */
@Injectable()
export class UsersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly colleges: CollegesService,
  ) {}

  findByEmail(email: string) {
    return this.prisma.db.user.findUnique({ where: { email }, include: userWithRelations });
  }

  findById(id: string, tx: Tx = this.prisma.db) {
    return tx.user.findUnique({ where: { id }, include: userWithRelations });
  }

  async isEmailTaken(email: string, tx: Tx): Promise<boolean> {
    return (await tx.user.count({ where: { email } })) > 0;
  }

  async create(
    tx: Tx,
    data: {
      name: string;
      email: string;
      passwordHash: string;
      collegeId: string | null;
      unlistedCollegeName?: string | null;
      role: Role;
      roleCollegeId: string | null;
    },
  ) {
    return tx.user.create({
      data: {
        name: data.name,
        email: data.email,
        passwordHash: data.passwordHash,
        collegeId: data.collegeId,
        unlistedCollegeName: data.unlistedCollegeName ?? null,
        roleAssignments: { create: { role: data.role, collegeId: data.roleCollegeId } },
      },
      include: userWithRelations,
    });
  }

  /** Small public profile for lists (e.g. an event's registrants). */
  async findSummaries(ids: string[]): Promise<Map<string, { email: string; collegeName: string | null }>> {
    const users = await this.prisma.db.user.findMany({
      where: { id: { in: ids } },
      select: { id: true, email: true, college: { select: { name: true } } },
    });
    return new Map(users.map((u) => [u.id, { email: u.email, collegeName: u.college?.name ?? null }]));
  }

  /** Builds the identity that goes into the access token. */
  async toAuthUser(userId: string): Promise<AuthUser> {
    const user = await this.findById(userId);
    if (!user) throw AppError.unauthenticated();
    const memberCollege = await this.colleges.findByEmail(user.email);
    return {
      id: user.id,
      email: user.email,
      roles: user.roleAssignments,
      memberCollegeId: memberCollege?.status === "ACTIVE" ? memberCollege.id : null,
    };
  }

  async me(userId: string): Promise<MeView> {
    const user = await this.findById(userId);
    if (!user) throw AppError.notFound("User");
    return {
      id: user.id,
      name: user.name,
      email: user.email,
      roles: user.roleAssignments,
      college: user.college ? { id: user.college.id, name: user.college.name, city: user.college.city } : null,
      unlistedCollegeName: user.unlistedCollegeName,
      isVerifiedMember: !!user.college && emailMatchesDomain(user.email, user.college.emailDomain),
    };
  }
}
