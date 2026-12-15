import Link from "next/link";

type ToolId = "regal" | "amazon" | "offers";

const tools: ReadonlyArray<{ id: ToolId; href: string; label: string }> = [
  { id: "regal", href: "/", label: "Regal lookup" },
  { id: "amazon", href: "/amazon", label: "Amazon matching" },
  { id: "offers", href: "/offers", label: "Supplier offers" },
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
        {tools.map((tool) => (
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
    </div>
  );
}
