import Link from "next/link";
import { NewVersion } from "@/components/new-version";
import { AccountMenu } from "@/components/account-menu";

type ToolId = "regal" | "amazon" | "offers" | "shortlist" | "users";

// hidden: not shown in the header for now (owner, 28 Dec 2026); the pages still open by their address
const tools: ReadonlyArray<{ id: ToolId; href: string; label: string; hidden?: boolean }> = [
  { id: "regal", href: "/regal", label: "Regal lookup", hidden: true },
  { id: "amazon", href: "/amazon", label: "Amazon matching", hidden: true },
  { id: "offers", href: "/offers", label: "Supplier offers" },
  { id: "shortlist", href: "/shortlist", label: "Shortlisted" },
];

export function ToolNavigation({
  active,
  buildVersion,
}: {
  active: ToolId;
  buildVersion: string;
}) {
  const [commit, builtAtIso = ""] = buildVersion.split("|");
  const isDevelopment = commit === "development";
  const builtAt = builtAtIso ? new Date(builtAtIso) : null;
  const builtAtText =
    builtAt && !Number.isNaN(builtAt.getTime())
      ? builtAt.toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Europe/London" })
      : "";
  const shortVersion = isDevelopment ? "LOCAL" : commit.slice(0, 7);
  const versionDescription = `${isDevelopment ? "Local development build" : `Build from commit ${commit}`}${builtAtText ? `, built ${builtAtText} (UK time)` : ""}`;

  return (
    <div className="topbar-right tool-header">
      <nav className="tool-navigation" aria-label="FinderApp tools">
        {tools.filter((tool) => !tool.hidden).map((tool) => (
          <Link
            key={tool.id}
            className="topbar-link tool-nav-link"
            href={tool.href}
            aria-current={active === tool.id ? "page" : undefined}
          >
            {tool.label}
          </Link>
        ))}
      </nav>
      <span className="build-version" aria-label={versionDescription} title={versionDescription}>
        <span className="build-version-dot" aria-hidden="true" />
        <span className="build-version-label">{isDevelopment ? "DEV" : "BUILD"}</span>
        <code>{shortVersion}</code>
        {builtAtText ? <span className="build-version-time">{builtAtText}</span> : null}
      </span>
      <NewVersion commit={commit} />
      <AccountMenu />
    </div>
  );
}
