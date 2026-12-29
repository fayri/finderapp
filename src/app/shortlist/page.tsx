import type { Metadata } from "next";
import { ShortlistPage } from "@/components/shortlist-page";
import { getBuildVersion } from "@/lib/build-version";

export const metadata: Metadata = { title: "Shortlisted — FinderApp" };

export default function Page() {
  return <ShortlistPage buildVersion={getBuildVersion()} />;
}
