import type { Metadata } from "next";
import { UsersPanel } from "@/components/users-panel";

export const metadata: Metadata = { title: "Users — FinderApp" };

export default function UsersPage() {
  return <UsersPanel />;
}
