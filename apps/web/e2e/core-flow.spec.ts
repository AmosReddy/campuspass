/**
 * The prototype's whole story in one test:
 * college signs up → posts an event with a poster → student signs up → finds it → registers
 * (10-min hold + form) → gets QR (page + email) → college scans it at the gate → second scan rejected.
 */
import { expect, test, type Page } from "@playwright/test";

const run = Date.now().toString(36);
const domain = `e2e${run}.edu`;
const collegeAdmin = { email: `events@${domain}`, password: "Password123" };
const student = { name: "Kavya Nair", email: `kavya.${run}@gmail.com`, password: "Password123" };
const eventTitle = `Campus Hack Night ${run}`;

/** "YYYY-MM-DDTHH:mm" in IST for <input type="datetime-local">. */
function istInput(msFromNow: number): string {
  const ist = new Date(Date.now() + msFromNow + 5.5 * 3600_000);
  return ist.toISOString().slice(0, 16);
}

/** A tiny valid PNG (1×1 marigold pixel). */
const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP4/5/hPwAHggJ/PchI7wAAAABJRU5ErkJggg==",
  "base64",
);

async function logOut(page: Page) {
  await page.getByRole("banner").getByRole("button", { name: "Log out" }).click();
  await expect(page.getByRole("banner").getByRole("link", { name: "Log in" })).toBeVisible();
}

test("college posts an event, student registers, college scans the ticket", async ({ page, request }) => {
  // ── 1. Institute admin signs up on the single /auth page ────────────────
  await page.goto("/college/signup"); // old URL still works → redirects to /auth
  await expect(page).toHaveURL(/\/auth\?mode=signup&type=institute/);
  await expect(page.getByRole("radio", { name: "Institute admin" })).toBeChecked();
  await page.getByLabel("Your name").fill("Events Office");
  await page.getByLabel("College name").fill(`E2E Institute ${run}`);
  // edge case: a Gmail address can't register a college
  await page.getByLabel("Official college email").fill(`events.${run}@gmail.com`);
  await page.getByLabel("Create a password").fill(collegeAdmin.password);
  await page.getByRole("button", { name: "Register college" }).click();
  await expect(page.getByText("Use your official college email")).toBeVisible();
  await page.getByLabel("Official college email").fill(collegeAdmin.email);
  await page.getByRole("button", { name: "Register college" }).click();
  await expect(page.getByRole("heading", { name: "Your events" })).toBeVisible();

  // ── 2. College creates, illustrates and publishes an event ─────────────
  await page.getByRole("link", { name: "Create event" }).click();
  await page.getByLabel("Title").fill(eventTitle);
  await page.getByLabel("Description").fill("An evening of building things with friends from every college.");
  await page.getByLabel("Category").selectOption("HACKATHON");
  await page.getByLabel("Tags").fill("ai, web");
  await page.getByLabel("Venue").fill("Main Auditorium");
  // starts in 1 hour → check-in (opens 2 h before start) is already open for the scan step
  await page.getByLabel("Starts (IST)").fill(istInput(60 * 60_000));
  await page.getByLabel("Ends (IST)").fill(istInput(4 * 60 * 60_000));
  await page.getByLabel("Registration closes").fill(istInput(30 * 60_000));
  await page.getByLabel("Capacity").fill("2");
  await page.getByRole("button", { name: "Save draft" }).click();
  await expect(page.getByText("This event is a draft")).toBeVisible();

  await page.locator("#poster").setInputFiles({ name: "poster.png", mimeType: "image/png", buffer: PNG });
  await expect(page.getByAltText("Current poster")).toBeVisible();
  await page.getByRole("button", { name: "Publish event" }).click();
  await expect(page.getByRole("link", { name: "View public page" })).toBeVisible();
  await logOut(page);

  // ── 3. Student signs up and finds the event ────────────────────────────
  await page.goto("/auth");
  await page.getByRole("tab", { name: "Sign up" }).click();
  await page.getByText("Student", { exact: true }).click();
  await page.getByLabel("Full name").fill(student.name);
  // college not registered on CampusPass → type its name
  await page.getByLabel("College", { exact: true }).selectOption({ label: "My college isn't listed" });
  await page.getByLabel("College name").fill("Government Arts College");
  await page.getByLabel("College email").fill(student.email);
  await page.getByLabel("Create a password").fill(student.password);
  await page.getByRole("button", { name: "Create student account" }).click();
  await expect(page.getByRole("heading", { name: "What's on at colleges near you" })).toBeVisible();

  await page.getByRole("searchbox", { name: "Search events" }).fill(`hack night ${run}`);
  await page.getByRole("link", { name: new RegExp(eventTitle) }).click();
  await expect(page.getByRole("heading", { name: eventTitle })).toBeVisible();
  // Next keeps the previous page mounted but hidden, so always scope to the visible region
  await expect(page.getByRole("complementary").getByText("2 spots left")).toBeVisible();

  // ── 4. Register: seat held for 10 minutes, then the details form ───────
  await page.getByRole("button", { name: "Register", exact: true }).click();
  await expect(page.getByRole("timer")).toContainText(/0?9:[0-5]\d|10:00/);
  await page.getByLabel("Phone number").fill("98765 43210");
  await page.getByLabel("Department").fill("Computer Science");
  await page.getByLabel("Year of study").selectOption("3");

  const ticketsResponse = page.waitForResponse((r) => r.url().endsWith("/me/tickets") && r.ok());
  await page.getByRole("button", { name: "Confirm registration" }).click();
  await expect(page.getByText("We've also emailed this ticket to you.", { exact: false })).toBeVisible();
  const { items } = (await (await ticketsResponse).json()) as { items: { qrToken: string; event: { title: string } }[] };
  const qrToken = items.find((t) => t.event.title === eventTitle)!.qrToken;
  await expect(page.getByRole("article", { name: `Ticket for ${eventTitle}` }).getByAltText("Entry QR code")).toBeVisible();

  // ── 5. The ticket email reaches the registered address ─────────────────
  await expect
    .poll(
      async () => {
        const res = await request.get(`http://localhost:8025/api/v1/search?query=${encodeURIComponent(`to:"${student.email}"`)}`);
        const body = (await res.json()) as { messages: { Subject: string }[] };
        return body.messages.map((m) => m.Subject);
      },
      { timeout: 20_000 },
    )
    .toContain(`Your ticket: ${eventTitle}`);
  await logOut(page);

  // ── 6. At the gate: college account scans the QR ───────────────────────
  await page.goto("/auth");
  await page.getByLabel("Email").fill(collegeAdmin.email);
  await page.getByLabel("Password").fill(collegeAdmin.password);
  await page.getByRole("button", { name: "Log in" }).click();
  await expect(page.getByRole("heading", { name: "Your events" })).toBeVisible();

  await page.getByRole("link", { name: "Scan tickets" }).first().click();
  await page.getByLabel("No camera? Paste the ticket code").fill(qrToken);
  await page.getByRole("button", { name: "Check ticket" }).click();
  await expect(page.getByText("Admit", { exact: true })).toBeVisible();
  await expect(page.getByText(student.name)).toBeVisible();

  await page.getByRole("button", { name: "Check ticket" }).click();
  await expect(page.getByText("Already checked in")).toBeVisible();
});
