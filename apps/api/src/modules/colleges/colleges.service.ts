import { Injectable } from "@nestjs/common";
import type { CollegeSummary } from "@campuspass/shared";
import { PrismaService, type Tx } from "../../infra/prisma.service.js";

export interface CreateCollegeData {
  name: string;
  address?: string | null;
  city?: string | null;
  emailDomain: string;
  status: "PENDING" | "ACTIVE";
}

/** Owns the `colleges` table. Other modules go through this service. */
@Injectable()
export class CollegesService {
  constructor(private readonly prisma: PrismaService) {}

  async listActive(): Promise<CollegeSummary[]> {
    return this.prisma.db.college.findMany({
      where: { status: "ACTIVE" },
      select: { id: true, name: true, city: true },
      orderBy: { name: "asc" },
    });
  }

  /**
   * Find registered colleges by name for the search bar — case-insensitive "contains" match,
   * so "vellore", "VIT" or "institute of tech" all work. Only active colleges are visible.
   */
  async search(q: string): Promise<CollegeSummary[]> {
    // Prisma turns "contains" into ILIKE '%term%' without escaping, so % and _ typed by a user would act
    // as wildcards ("%%" would match every college). Escape them so they are matched literally.
    const term = q.trim().replace(/[\\%_]/g, (c) => `\\${c}`);
    return this.prisma.db.college.findMany({
      where: {
        status: "ACTIVE",
        // Students often search by short name ("VIT", "NIT"), which is usually the email domain.
        OR: [{ name: { contains: term, mode: "insensitive" } }, { emailDomain: { contains: term.toLowerCase() } }],
      },
      select: { id: true, name: true, city: true },
      orderBy: { name: "asc" },
      take: 10,
    });
  }

  async getActive(id: string): Promise<CollegeSummary | null> {
    return this.prisma.db.college.findFirst({
      where: { id, status: "ACTIVE" },
      select: { id: true, name: true, city: true },
    });
  }

  findById(id: string, tx: Tx = this.prisma.db) {
    return tx.college.findUnique({ where: { id } });
  }

  /** The college whose official domain equals this email's domain (exact match), if any. */
  async findByEmail(email: string, tx: Tx = this.prisma.db) {
    const domain = email.slice(email.lastIndexOf("@") + 1).toLowerCase();
    return tx.college.findUnique({ where: { emailDomain: domain } });
  }

  async isDomainTaken(emailDomain: string, tx: Tx): Promise<boolean> {
    return (await tx.college.count({ where: { emailDomain } })) > 0;
  }

  create(tx: Tx, data: CreateCollegeData) {
    return tx.college.create({ data });
  }
}
