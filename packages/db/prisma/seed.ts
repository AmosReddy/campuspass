/**
 * Demo data for local development:  pnpm db:seed
 * Safe to run repeatedly — it wipes the demo tables first (NEVER run against production).
 *
 * Every demo account uses the password:  Password123
 */
import path from "node:path";
import { config } from "dotenv";
import argon2 from "argon2";
import { createPrismaClient, type Prisma } from "../src/index.js";

config({ path: path.resolve(import.meta.dirname, "../../../.env"), quiet: true });

const PASSWORD = "Password123";
const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;

async function main() {
  if (process.env.NODE_ENV === "production") throw new Error("Refusing to seed a production database");
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL is not set");
  const prisma = createPrismaClient({ connectionString: url });

  // Wipe in dependency order.
  await prisma.$transaction([
    prisma.ticket.deleteMany(),
    prisma.registration.deleteMany(),
    prisma.event.deleteMany(),
    prisma.refreshToken.deleteMany(),
    prisma.roleAssignment.deleteMany(),
    prisma.user.deleteMany(),
    prisma.college.deleteMany(),
    prisma.outboxEvent.deleteMany(),
    prisma.idempotencyKey.deleteMany(),
    prisma.auditLog.deleteMany(),
  ]);

  const passwordHash = await argon2.hash(PASSWORD, { type: argon2.argon2id });

  const colleges = await Promise.all(
    [
      { name: "Vellore Institute of Technology", city: "Vellore", address: "Katpadi Road, Vellore, TN", emailDomain: "vit.ac.in" },
      { name: "National Institute of Technology Trichy", city: "Tiruchirappalli", address: "Tanjore Main Road, Trichy, TN", emailDomain: "nitt.edu" },
      { name: "Anna University", city: "Chennai", address: "Sardar Patel Road, Guindy, Chennai", emailDomain: "annauniv.edu" },
    ].map((c) => prisma.college.create({ data: { ...c, status: "ACTIVE" } })),
  );
  const [vit, nitt, anna] = colleges as [(typeof colleges)[0], (typeof colleges)[0], (typeof colleges)[0]];

  async function user(name: string, email: string, collegeId: string | null, role: "STUDENT" | "COLLEGE_ADMIN") {
    return prisma.user.create({
      data: {
        name,
        email,
        passwordHash,
        collegeId,
        roleAssignments: { create: { role, collegeId: role === "COLLEGE_ADMIN" ? collegeId : null } },
      },
    });
  }

  const vitAdmin = await user("VIT Events Office", "admin@vit.ac.in", vit.id, "COLLEGE_ADMIN");
  const nittAdmin = await user("NITT Events Office", "admin@nitt.edu", nitt.id, "COLLEGE_ADMIN");
  const annaAdmin = await user("Anna Univ Events Office", "admin@annauniv.edu", anna.id, "COLLEGE_ADMIN");

  await user("Asha Kumar", "asha@vit.ac.in", vit.id, "STUDENT"); // verified VIT member
  await user("Rahul Menon", "rahul@nitt.edu", nitt.id, "STUDENT"); // verified NITT member
  await user("Priya Sharma", "priya@annauniv.edu", anna.id, "STUDENT"); // verified Anna member
  await user("Karthik Raj", "karthik.raj@gmail.com", vit.id, "STUDENT"); // says VIT, but personal email → not verified
  await user("Meera Iyer", "meera@gmail.com", null, "STUDENT"); // college not listed

  // Events start at a realistic local time: N days from today at the given IST hour.
  function istDate(inDays: number, istHour: number): Date {
    const d = new Date();
    d.setUTCHours(0, 0, 0, 0);
    return new Date(d.getTime() + inDays * DAY + (istHour - 5.5) * HOUR);
  }
  function event(
    collegeId: string,
    createdById: string,
    e: Omit<Prisma.EventUncheckedCreateInput, "collegeId" | "createdById" | "startsAt" | "endsAt" | "registrationClosesAt"> & {
      inDays: number;
      hours: number;
      istHour?: number;
    },
  ) {
    const { inDays, hours, istHour = 10, ...rest } = e;
    const startsAt = istDate(inDays, istHour);
    return prisma.event.create({
      data: {
        ...rest,
        collegeId,
        createdById,
        startsAt,
        endsAt: new Date(startsAt.getTime() + hours * HOUR),
        registrationClosesAt: new Date(startsAt.getTime() - 2 * HOUR),
        publishedAt: rest.status === "PUBLISHED" ? new Date() : null,
      },
    });
  }

  await Promise.all([
    event(vit.id, vitAdmin.id, {
      title: "VIT Hack Night 2026",
      description: "A 24-hour hackathon open to every college. Build anything with AI, web or hardware. Mentors, food and swag included.",
      category: "HACKATHON", tags: ["ai", "web dev", "hardware"], venue: "Anna Auditorium, VIT Vellore",
      capacity: 200, visibility: "OPEN", status: "PUBLISHED", inDays: 10, hours: 24, istHour: 9,
    }),
    event(vit.id, vitAdmin.id, {
      title: "Intro to Robotics Workshop (VIT students only)",
      description: "Hands-on workshop building a line-following robot. Kits provided. Only for VIT students.",
      category: "WORKSHOP", tags: ["robotics", "hardware"], venue: "TT Lab 3, VIT Vellore",
      capacity: 30, visibility: "COLLEGE_ONLY", status: "PUBLISHED", inDays: 5, hours: 4,
    }),
    event(vit.id, vitAdmin.id, {
      title: "Riviera Dance Battle",
      description: "Inter-college dance competition — solo and crew categories. Show your best moves!",
      category: "CULTURAL", tags: ["dance", "music"], venue: "Open Air Theatre, VIT Vellore",
      capacity: 3, visibility: "OPEN", status: "PUBLISHED", inDays: 14, hours: 5, istHour: 17,
    }),
    event(vit.id, vitAdmin.id, {
      title: "Design Sprint (draft)",
      description: "A UI/UX design sprint. Still being planned — not visible to students.",
      category: "WORKSHOP", tags: ["design"], venue: "SJT 101",
      capacity: 40, visibility: "OPEN", status: "DRAFT", inDays: 20, hours: 6,
    }),
    event(nitt.id, nittAdmin.id, {
      title: "Pragyan Tech Talk: Scaling Systems",
      description: "Learn how large-scale systems handle millions of users. Talk by industry engineers, followed by Q&A.",
      category: "TECH_TALK", tags: ["web dev", "systems"], venue: "Barn Hall, NIT Trichy",
      capacity: 300, visibility: "OPEN", status: "PUBLISHED", inDays: 3, hours: 2,
    }),
    event(nitt.id, nittAdmin.id, {
      title: "NITT Internal Coding Contest",
      description: "Competitive programming contest for NIT Trichy students. Prizes for the top 10.",
      category: "COMPETITION", tags: ["coding", "dsa"], venue: "Orion Labs, NIT Trichy",
      capacity: 100, visibility: "COLLEGE_ONLY", status: "PUBLISHED", inDays: 7, hours: 3,
    }),
    event(nitt.id, nittAdmin.id, {
      title: "Festember Music Night",
      description: "Live bands from colleges across Tamil Nadu. Open to all students.",
      category: "CULTURAL", tags: ["music"], venue: "Main Grounds, NIT Trichy",
      capacity: 500, visibility: "OPEN", status: "PUBLISHED", inDays: 21, hours: 4, istHour: 18,
    }),
    event(anna.id, annaAdmin.id, {
      title: "Kurukshetra AI Workshop",
      description: "Build and deploy your first machine learning model. Laptop required.",
      category: "WORKSHOP", tags: ["ai", "ml"], venue: "Vivekananda Auditorium, CEG",
      capacity: 60, visibility: "OPEN", status: "PUBLISHED", inDays: 8, hours: 6,
    }),
    event(anna.id, annaAdmin.id, {
      title: "Inter-college Cricket Cup",
      description: "T20 tournament between college teams. Spectators welcome; register to get a seat in the stands.",
      category: "SPORTS", tags: ["cricket", "sports"], venue: "CEG Grounds",
      capacity: 150, visibility: "OPEN", status: "PUBLISHED", inDays: 12, hours: 8,
    }),
    event(anna.id, annaAdmin.id, {
      title: "Anna Univ Alumni Meetup",
      description: "Networking evening for Anna University students with alumni from top companies.",
      category: "OTHER", tags: ["networking"], venue: "Alumni Centre, Guindy",
      capacity: 80, visibility: "COLLEGE_ONLY", status: "PUBLISHED", inDays: 9, hours: 3,
    }),
  ]);

  // eslint-disable-next-line no-console
  console.log(`Seeded ${colleges.length} colleges, 8 users and 10 events. Password for every account: ${PASSWORD}`);
  await prisma.$disconnect();
}

main().catch((err) => {
  // eslint-disable-next-line no-console
  console.error(err);
  process.exit(1);
});
