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
