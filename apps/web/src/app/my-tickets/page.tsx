import { Suspense } from "react";
import { RequireRole } from "@/components/require-role";
import { Spinner } from "@/components/ui";
import { TicketList } from "./ticket-list";

export const metadata = { title: "My tickets" };

export default function MyTicketsPage() {
  return (
    <div className="space-y-8">
      <h1 className="text-4xl font-extrabold">My tickets</h1>
      <Suspense fallback={<Spinner label="Loading tickets" />}>
        <RequireRole role="STUDENT">
          <TicketList />
        </RequireRole>
      </Suspense>
    </div>
  );
}
