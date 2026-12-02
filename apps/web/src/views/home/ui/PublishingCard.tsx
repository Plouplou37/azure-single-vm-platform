// The managers' column: not the feed of what they published, but, for each type of publication,
// when the last one went out (and which) and how many over 12 months
import Link from "next/link";
import { IoArrowForward } from "react-icons/io5";
import { CATEGORY_LABEL, type Category } from "@/entities/publication";
import { parisDate } from "@/shared/lib";
import { EmptyState, SectionTitle } from "@/shared/ui";
import { daysSince, type LatestPublication } from "../model/overview";

const CATEGORIES = Object.keys(CATEGORY_LABEL) as Category[];

export function PublishingCard({ latest, now }: { latest: LatestPublication[] | null; now: Date }) {
  const byCategory = new Map((latest ?? []).map((l) => [l.category, l]));
  return (
    <section className="flex min-w-0 flex-col gap-4 rounded-lg bg-surface-bg p-4 sm:p-5">
      <SectionTitle
        title="Publications"
        action={
          <Link href="/publications" className="inline-flex items-center gap-1 text-xs font-medium text-bleu-atlantis hover:underline">
            Toutes <IoArrowForward className="h-3.5 w-3.5" aria-hidden />
          </Link>
        }
      />
      {latest === null ? (
        <EmptyState>Publications indisponibles pour l'instant.</EmptyState>
      ) : (
        <ul className="flex flex-col gap-2">
          {CATEGORIES.map((category) => {
            const l = byCategory.get(category);
            return (
              <li key={category} className="relative rounded-lg border bg-surface px-3 py-2.5 shadow-sm">
                <div className="flex items-baseline justify-between gap-2">
                  <span className="min-w-0 truncate text-xs font-medium uppercase text-content-secondary">{CATEGORY_LABEL[category]}</span>
                  <span className="shrink-0 text-xs text-content-muted tabular-nums">{l ? `${l.lastYear} en 12 mois` : ""}</span>
                </div>
                {l ? (
                  <>
                    <Link href={`/publications/${l.last.id}`} className="mt-0.5 block truncate text-sm font-medium after:absolute after:inset-0 hover:text-bleu-atlantis">
                      {l.last.title}
                    </Link>
                    <p className="text-xs text-content-secondary tabular-nums">
                      {parisDate(l.last.publishedAt)} · il y a {daysSince(l.last.publishedAt, now)} j
                    </p>
                  </>
                ) : (
                  <p className="mt-0.5 text-sm text-content-muted">Jamais publiée</p>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
