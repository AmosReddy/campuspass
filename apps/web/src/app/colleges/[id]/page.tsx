import { Suspense } from "react";
import { Spinner } from "@/components/ui";
import { CollegePage } from "./college-page";

export default function CollegeEventsPage() {
  return (
    <Suspense fallback={<Spinner />}>
      <CollegePage />
    </Suspense>
  );
}
