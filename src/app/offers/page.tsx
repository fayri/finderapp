import type { Metadata } from "next";
import { AmazonWorkbench } from "@/components/amazon-workbench";
import { getBuildVersion } from "@/lib/build-version";

export const metadata: Metadata = {
  title: "Supplier offers — FinderApp",
  description: "Check a supplier's offer file (xlsx or csv) against Amazon UK: map the columns, type any missing prices, search and cost every product.",
};

// Supplier offers (owner, 15 Dec 2026): small offer files checked often. Same search, matching and profit as Amazon
// matching; every product is searched fresh, and missing required columns get an input box per row.
export default function SupplierOffersPage() {
  return <AmazonWorkbench buildVersion={getBuildVersion()} mode="offers" />;
}
