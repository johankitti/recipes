import {
  createRootRoute,
  HeadContent,
  Link,
  Scripts,
} from "@tanstack/react-router";
import type { ReactNode } from "react";
import { Segmented } from "#/components/segmented";
import { updateSettings, useSettings } from "#/lib/storage";
import appCss from "../styles.css?url";

export const Route = createRootRoute({
  head: () => ({
    meta: [
      { charSet: "utf-8" },
      { name: "viewport", content: "width=device-width, initial-scale=1" },
      { name: "theme-color", content: "#faf8f5" },
      { title: "Recipes" },
    ],
    links: [{ rel: "stylesheet", href: appCss }],
  }),
  shellComponent: RootDocument,
});

function RootDocument({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <head>
        <HeadContent />
      </head>
      <body>
        <Header />
        <main className="mx-auto max-w-5xl px-5 pt-6 pb-24">{children}</main>
        <Scripts />
      </body>
    </html>
  );
}

function Header() {
  const settings = useSettings();
  return (
    <header className="border-line bg-paper/90 border-b backdrop-blur">
      <div className="mx-auto flex max-w-5xl items-center justify-between gap-4 px-5 py-3">
        <Link
          className="font-serif text-xl font-semibold tracking-tight"
          to="/"
        >
          Recipes
        </Link>
        <Segmented
          label="Units"
          onChange={(units) => updateSettings({ units })}
          options={[
            { value: "original", label: "Original" },
            { value: "swedish", label: "Svenska mått" },
          ]}
          value={settings.units}
        />
      </div>
    </header>
  );
}
