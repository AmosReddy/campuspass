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
  // lands on the institute home, named after the college
  await expect(page.getByRole("heading", { name: `E2E Institute ${run}` })).toBeVisible();
  await expect(page.getByText("No events yet")).toBeVisible();

  // ── 2. "+" → post an event (with poster) → it appears on the admin home ────
  await page.getByRole("link", { name: "Post a new event" }).click();
  await page.getByLabel("Event poster (optional)").setInputFiles({ name: "poster.png", mimeType: "image/png", buffer: PNG });
  await page.getByLabel("Title").fill(eventTitle);
  await page.getByLabel("About the event").fill("An evening of building things with friends from every college.");
  await page.getByLabel("Venue").fill("Main Auditorium");
  // starts in 1 hour → check-in (opens 2 h before start) is already open for the scan step
  await page.getByLabel("Date and start time (IST)").fill(istInput(60 * 60_000));
  await page.getByLabel("Ends (IST)").fill(istInput(4 * 60 * 60_000));
  await page.getByLabel("Who can register").selectOption("OPEN");
  await page.getByLabel("Capacity").fill("2");
  await page.getByRole("button", { name: "Post", exact: true }).dblclick(); // double-click → still one event
  await expect(page.getByText("Event posted.")).toBeVisible();
  const upcoming = page.getByRole("region", { name: "Upcoming events" });
  await expect(upcoming.getByRole("link", { name: new RegExp(eventTitle) })).toHaveCount(1);
  await logOut(page);

  // ── 3. Student signs up (college not on CampusPass) and finds the event by college search ──
  await page.goto("/auth");
  await page.getByRole("tab", { name: "Sign up" }).click();
  await page.getByText("Student", { exact: true }).click();
  await page.getByLabel("Full name").fill(student.name);
  await page.getByLabel("College", { exact: true }).selectOption({ label: "My college isn't listed" });
  await page.getByLabel("College name").fill("Government Arts College");
  await page.getByLabel("College email").fill(student.email);
  await page.getByLabel("Create a password").fill(student.password);
  await page.getByRole("button", { name: "Create student account" }).click();
  await expect(page.getByText("Government Arts College isn't on CampusPass yet")).toBeVisible();

  const search = page.getByRole("searchbox", { name: "Search for a college" });
  await search.fill("Imaginary University of Nowhere");
  await expect(page.getByText("is not available on CampusPass yet")).toBeVisible();
  await search.fill(`E2E Institute ${run}`);
  await page.getByRole("list", { name: "Matching colleges" }).getByRole("link").click();
  await expect(page.getByRole("heading", { name: `E2E Institute ${run}` })).toBeVisible();
  await page.getByRole("main").getByRole("link", { name: new RegExp(eventTitle) }).click();
  await expect(page.getByRole("heading", { name: eventTitle })).toBeVisible();
  // Next keeps the previous page mounted but hidden, so always scope to the visible region
  await expect(page.getByRole("complementary").getByText("2 spots left")).toBeVisible();

  // ── 4. Register: seat held for 10 minutes, then the form (name, college, phone, email) ───
  await page.getByRole("complementary").getByRole("button", { name: "Register", exact: true }).click();
  await expect(page.getByRole("timer")).toContainText(/0?9:[0-5]\d|10:00/);
  // prefilled from the account: name and the typed (unlisted) college; email is fixed
  await expect(page.getByLabel("Full name")).toHaveValue(student.name);
  await expect(page.getByLabel("College", { exact: true })).toHaveValue("Government Arts College");
  await expect(page.getByLabel("Email", { exact: true })).toHaveValue(student.email);
  await expect(page.getByLabel("Email", { exact: true })).not.toBeEditable();
  await page.getByLabel("Phone number").fill("12345"); // edge case: invalid phone
  await page.getByRole("button", { name: "Register", exact: true }).click();
  await expect(page.getByText("Enter a 10-digit mobile number")).toBeVisible();
  await page.getByLabel("Phone number").fill("98765 43210");

  const ticketsResponse = page.waitForResponse((r) => r.url().endsWith("/me/tickets") && r.ok());
  await page.getByRole("button", { name: "Register", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Registration completed" })).toBeVisible();
  await expect(page.getByText(`Your QR code has been sent to ${student.email}`)).toBeVisible();
  const { items } = (await (await ticketsResponse).json()) as { items: { qrToken: string; event: { title: string } }[] };
  const qrToken = items.find((t) => t.event.title === eventTitle)!.qrToken;
  await expect(page.getByRole("main").getByAltText("Entry QR code")).toBeVisible();
  // refreshing the completion page doesn't register again — it still shows the same ticket
  await page.reload();
  await expect(page.getByRole("heading", { name: "Registration completed" })).toBeVisible();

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
  await expect(page.getByRole("heading", { name: `E2E Institute ${run}` })).toBeVisible();

  // admin opens the event → "Scan event attenders"
  await page.getByRole("region", { name: "Upcoming events" }).getByRole("link", { name: new RegExp(eventTitle) }).click();
  await page.getByRole("link", { name: "Scan event attenders" }).click();
  await expect(page.getByRole("heading", { name: "Scan event attenders" })).toBeVisible();
  // (camera scanning can't run headless; the paste box sends the same code the camera would read)
  await page.getByLabel("No camera? Paste the ticket code").fill(qrToken);
  await page.getByRole("button", { name: "Check ticket" }).click();
  await expect(page.getByText("Student verified", { exact: true })).toBeVisible();
  await expect(page.getByText(student.name).filter({ visible: true })).toBeVisible();

  // edge case: the same QR again
  await page.getByRole("button", { name: "Check ticket" }).click();
  await expect(page.getByText("Already verified", { exact: true })).toBeVisible();

  // ── 7. The student gets "Welcome to the event" by email — exactly once ──────
  const welcomeMails = async () => {
    const res = await request.get(`http://localhost:8025/api/v1/search?query=${encodeURIComponent(`to:"${student.email}"`)}`);
    const body = (await res.json()) as { messages: { Subject: string }[] };
    return body.messages.filter((m) => m.Subject === `Welcome to ${eventTitle}!`).length;
  };
  await expect.poll(welcomeMails, { timeout: 20_000 }).toBe(1);
  await page.waitForTimeout(3000); // give a (wrong) second email time to appear
  expect(await welcomeMails()).toBe(1);
});
