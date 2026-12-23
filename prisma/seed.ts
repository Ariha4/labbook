/**
 * Demo data for local development: one lab, an admin and a member, three
 * instruments and a few bookings in the coming week.
 *
 * Safe to run repeatedly: people, the lab and equipment are upserted by their
 * unique keys, and the demo lab's bookings are replaced on each run.
 */
import "dotenv/config";
import { LabRole } from "../src/generated/prisma/client";
import { atOffset, nextMondayUtc } from "../src/lib/week";
import { createPrismaClient } from "../src/server/db";

const db = createPrismaClient();

const EQUIPMENT = [
  { name: "Confocal microscope", location: "Imaging room B12" },
  { name: "qPCR machine", location: "Bench 4" },
  { name: "Ultracentrifuge", location: "Cold room" },
] as const;

async function main() {
  const lab = await db.lab.upsert({
    where: { slug: "demo-lab" },
    update: {},
    create: { name: "Demo Lab", slug: "demo-lab" },
  });

  const people = [
    { email: "admin@example.com", name: "Dana Admin", role: LabRole.ADMIN },
    { email: "member@example.com", name: "Sam Member", role: LabRole.MEMBER },
  ];
  const users = [];
  for (const { email, name, role } of people) {
    const user = await db.user.upsert({
      where: { email },
      update: {},
      create: { email, name },
    });
    await db.membership.upsert({
      where: { userId_labId: { userId: user.id, labId: lab.id } },
      update: { role },
      create: { userId: user.id, labId: lab.id, role },
    });
    users.push(user);
  }

  const equipment = [];
  for (const item of EQUIPMENT) {
    equipment.push(
      await db.equipment.upsert({
        where: { labId_name: { labId: lab.id, name: item.name } },
        update: { location: item.location, active: true },
        create: { ...item, labId: lab.id },
      }),
    );
  }

  const [admin, member] = users;
  const [microscope, qpcr] = equipment;
  if (!admin || !member || !microscope || !qpcr)
    throw new Error("seed data is incomplete");

  const monday = nextMondayUtc(new Date());
  await db.$transaction([
    db.booking.deleteMany({ where: { equipment: { labId: lab.id } } }),
    db.booking.createMany({
      data: [
        // Back-to-back on the microscope: legal because ranges are half-open.
        {
          equipmentId: microscope.id,
          userId: admin.id,
          startsAt: atOffset(monday, 0, 9),
          endsAt: atOffset(monday, 0, 11),
          purpose: "Live-cell imaging",
        },
        {
          equipmentId: microscope.id,
          userId: member.id,
          startsAt: atOffset(monday, 0, 11),
          endsAt: atOffset(monday, 0, 13),
          purpose: "Fixed slides, batch 3",
        },
        {
          equipmentId: qpcr.id,
          userId: member.id,
          startsAt: atOffset(monday, 2, 14),
          endsAt: atOffset(monday, 2, 16.5),
          purpose: "Gene expression panel",
        },
      ],
    }),
  ]);

  console.log(
    `Seeded "${lab.name}": ${users.length} users, ${equipment.length} instruments, 3 bookings`,
  );

  // The demo users have no login. To use the API as yourself, sign in with GitHub
  // once, then re-run the seed with SEED_ADMIN_EMAIL set to your GitHub email.
  const yourEmail = process.env.SEED_ADMIN_EMAIL?.trim();
  if (yourEmail) {
    const you = await db.user.findUnique({ where: { email: yourEmail } });
    if (!you) {
      console.log(`No user with email ${yourEmail} yet: sign in once, then re-run.`);
      return;
    }
    await db.membership.upsert({
      where: { userId_labId: { userId: you.id, labId: lab.id } },
      update: { role: LabRole.ADMIN },
      create: { userId: you.id, labId: lab.id, role: LabRole.ADMIN },
    });
    console.log(`${yourEmail} is now an admin of "${lab.name}"`);
  }
}

main()
  .catch((error: unknown) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => db.$disconnect());
