import { Suspense } from "react";
import { Spinner } from "@/components/ui";
import { Home } from "./home";

export default function HomePage() {
  return (
    // what the home page shows depends on who is logged in → rendered in the browser
    <Suspense fallback={<Spinner />}>
      <Home />
    </Suspense>
  );
}
