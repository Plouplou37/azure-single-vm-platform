"use client";
// Writing a publication, as a post on a social network: a new one, a draft being changed, or a
// correction of a published one. A title, a text, photos and documents; who it is for (everyone, an
// organisation, ranges the author manages: all the funds of each) with the number of people it
// reaches today; its type
// (« Note ponctuelle » unless chosen); whether an e-mail goes too. Saving keeps a draft and opens it
// as its readers will see it; publishing is done from there.
// No HTML to write: an older draft or a correction that has HTML content keeps it (it can be taken
// off), and nothing adds one. A correction goes to the same people as what it corrects: its target
// is not chosen. The API checks everything again.
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import { IoClose, IoCodeSlashOutline } from "react-icons/io5";
import { AttachmentPicker } from "@/entities/document";
import {
  audienceText,
  CATEGORY_LABEL,
  hasLinkedImages,
  TARGET_LABEL,
  type Category,
  type PublicationDetail,
  type TargetKind,
} from "@/entities/publication";
import { api } from "@/shared/api";
import { errorMessage } from "@/shared/lib";
import { Alert, Button, ButtonLink, Loading, Note, SelectField, TextArea, TextField } from "@/shared/ui";

const CATEGORIES = Object.entries(CATEGORY_LABEL) as [Category, string][];
const TARGETS = Object.entries(TARGET_LABEL) as [TargetKind, string][];
const MAX_TEXT = 10_000; // as the API (publications.ts LIMITS.summary)

type Option = { id: number; name: string };
type FundOption = Option & { range: Option | null };
type FormOptions = { organisations: Option[]; funds: FundOption[] };

// What « Certaines gammes » offers: each range of the funds the publisher manages, with those
// funds (access is given by range: one fund already reaches everyone following its range). A fund
// in no range (administrators) is offered alone.
type Group = { key: string; name: string; funds: FundOption[]; isRange: boolean };
function groupsOf(funds: FundOption[]): Group[] {
  const groups = new Map<string, Group>();
  for (const f of funds) {
    const key = f.range ? `range-${f.range.id}` : `fund-${f.id}`;
    const group = groups.get(key) ?? { key, name: f.range?.name ?? f.name, funds: [], isRange: f.range !== null };
    group.funds.push(f);
    groups.set(key, group);
  }
  return [...groups.values()].sort((a, b) => a.name.localeCompare(b.name, "fr"));
}

export function PublicationForm({ publicationId, correctsId }: { publicationId?: number; correctsId?: number }) {
  const router = useRouter();
  const [options, setOptions] = useState<FormOptions | null>(null);
  const [existing, setExisting] = useState<PublicationDetail | null>(null); // the draft being changed
  const [original, setOriginal] = useState<PublicationDetail | null>(null); // what a correction corrects
  const [ready, setReady] = useState(false);

  const [category, setCategory] = useState<Category>("note"); // the neutral type, unless chosen
  const [title, setTitle] = useState("");
  const [summary, setSummary] = useState("");
  const [html, setHtml] = useState("");
  const [htmlName, setHtmlName] = useState(""); // the .html file it comes from
  const [target, setTarget] = useState<TargetKind>("all");
  const [organisationId, setOrganisationId] = useState<number | null>(null);
  const [fundIds, setFundIds] = useState<number[]>([]);
  const [sendEmail, setSendEmail] = useState(true);
  const [documents, setDocuments] = useState<number[]>([]);
  const [uploading, setUploading] = useState(false);
  const [audience, setAudience] = useState<number | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  // What the form offers, and what it starts from
  useEffect(() => {
    void (async () => {
      const [form, draft, corrected] = await Promise.all([
        api<FormOptions>("/publications/form"),
        publicationId ? api<PublicationDetail>(`/publications/${publicationId}`) : null,
        correctsId ? api<PublicationDetail>(`/publications/${correctsId}`) : null,
      ]);
      if (!form.ok) return setError(errorMessage(form.error));
      setOptions(form.data);
      const start = draft?.ok ? draft.data : null;
      const source = corrected?.ok ? corrected.data : null;
      if (draft && !draft.ok) return setError(errorMessage(draft.error));
      if (corrected && !corrected.ok) return setError(errorMessage(corrected.error));
      setExisting(start);
      // A draft that is a correction keeps the target of what it corrects (sent again as is)
      const targetSource = source ?? start;
      if ((start ?? source)?.html) setHtmlName("Contenu HTML d'origine");
      if (start) {
        setCategory(start.category);
        setTitle(start.title);
        setSummary(start.summary);
        setHtml(start.html ?? "");
        setSendEmail(start.sendEmail);
      } else if (source) {
        setCategory(source.category);
        setTitle(`Rectificatif : ${source.title}`.slice(0, 200));
        setSummary(source.summary);
        setHtml(source.html ?? "");
        setSendEmail(source.sendEmail);
      }
      if (source) setOriginal(source);
      if (targetSource) {
        setTarget(targetSource.target);
        setOrganisationId(targetSource.organisation?.id ?? null);
        setFundIds(targetSource.funds.map((f) => f.id));
      }
      setReady(true);
    })();
  }, [publicationId, correctsId]);

  const locked = original !== null || existing?.correctsId != null; // a correction: same people

  // How many people the target reaches today
  useEffect(() => {
    if (!ready) return;
    const params = new URLSearchParams({ target });
    if (target === "organisation") {
      if (organisationId === null) return setAudience(null);
      params.set("organisation", String(organisationId));
    }
    if (target === "funds") {
      if (fundIds.length === 0) return setAudience(null);
      params.set("funds", fundIds.join(","));
    }
    let current = true;
    void api<{ count: number }>(`/publications/audience?${params}`).then((r) => current && setAudience(r.ok ? r.data.count : null));
    return () => {
      current = false;
    };
  }, [ready, target, organisationId, fundIds]);

  // A range is chosen as a whole: all its funds, or none (an older draft with part of a range counts
  // as the range, and is sent whole)
  const groups = options ? groupsOf(options.funds) : [];
  const chosen = (g: Group) => g.funds.some((f) => fundIds.includes(f.id));
  const toggleGroup = (g: Group) => {
    const ids = g.funds.map((f) => f.id);
    setFundIds((list) => (chosen(g) ? list.filter((id) => !ids.includes(id)) : [...new Set([...list, ...ids])]));
  };
  const onDocuments = useCallback((ids: number[]) => setDocuments(ids), []);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError("");
    const body = {
      category,
      title,
      summary,
      html,
      target,
      organisationId: target === "organisation" ? organisationId : null,
      fundIds: target === "funds" ? (locked ? fundIds : groups.filter(chosen).flatMap((g) => g.funds.map((f) => f.id))) : [],
      sendEmail,
      documents,
      ...(original ? { correctsId: original.id } : {}),
    };
    const result = existing ? await api(`/publications/${existing.id}`, body) : await api<{ id: number }>("/publications", body);
    if (!result.ok) {
      setBusy(false);
      setError(errorMessage(result.error));
      window.scrollTo({ top: 0, behavior: "smooth" });
      return;
    }
    const id = existing ? existing.id : (result.data as { id: number }).id;
    router.push(`/publications/${id}`);
    router.refresh();
  }

  if (!ready) return error ? <Alert>{error}</Alert> : <Loading />;
  if (existing && !existing.actions.edit) return <Alert>{errorMessage("not_allowed")}</Alert>;

  const cancelHref = existing ? `/publications/${existing.id}` : original ? `/publications/${original.id}` : "/publications/gestion";

  return (
    <form onSubmit={submit} className="flex flex-col gap-5">
      <Alert>{error}</Alert>
      {original && (
        <Note className="rounded-md border border-theme-warning/40 bg-theme-warning-bg px-3 py-2">
          Rectificatif de « {original.title} ». Une fois publié, les deux publications renvoient l'une à l'autre.
        </Note>
      )}

      <TextField label="Titre" name="title" maxLength={200} value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Point marchés de la semaine" />

      <TextArea
        label="Texte"
        name="summary"
        rows={9}
        maxLength={MAX_TEXT}
        value={summary}
        onChange={(e) => setSummary(e.target.value)}
        placeholder="Écrivez votre publication. Les adresses web deviennent des liens."
        help={summary.length > MAX_TEXT * 0.9 ? `${summary.length.toLocaleString("fr-FR")} caractères sur ${MAX_TEXT.toLocaleString("fr-FR")}` : undefined}
      />

      {/* Photos (shown in the publication) and documents (listed below it) */}
      <div className="flex flex-col gap-2">
        {html && (
          <div className="flex min-h-10 items-center gap-2 rounded-md border px-2.5 py-1.5 text-sm">
            <IoCodeSlashOutline className="h-4 w-4 shrink-0 text-content-secondary" aria-hidden />
            <span className="min-w-0 flex-1 truncate">{htmlName || "Contenu HTML d'origine"} (conservé)</span>
            <button
              type="button"
              onClick={() => {
                setHtml("");
                setHtmlName("");
              }}
              aria-label={`Retirer ${htmlName || "le contenu HTML"}`}
              className="-mr-1 inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md hover:bg-surface-hover"
            >
              <IoClose className="h-4 w-4" aria-hidden />
            </button>
          </div>
        )}
        {html && hasLinkedImages(html) && (
          <Note className="rounded-md border border-theme-warning/40 bg-theme-warning-bg px-3 py-2">
            Ce contenu contient des images hébergées ailleurs (une adresse web, ou un fichier à côté du .html) : elles ne
            s'afficheront pas. Seules les images intégrées au fichier .html sont montrées aux lecteurs.
          </Note>
        )}
        <AttachmentPicker scope="for=publication" initial={existing?.documents ?? []} onChange={onDocuments} onBusyChange={setUploading} photos />
      </div>

      {/* Who it is for */}
      <fieldset className="flex flex-col gap-3">
        <legend className="mb-1 text-xs font-medium text-content-secondary">
          Pour<span className="ml-0.5 text-theme-error">*</span>
        </legend>
        {locked ? (
          <Note>Un rectificatif va aux mêmes destinataires que la publication qu'il corrige : {audienceText(original ?? existing!)}.</Note>
        ) : (
          <>
            <div className="grid gap-2 sm:grid-cols-3">
              {TARGETS.map(([value, label]) => (
                <label
                  key={value}
                  className={`flex cursor-pointer items-center gap-3 rounded-md border px-3 py-3 text-sm transition-colors ${
                    target === value ? "border-bleu-atlantis bg-bleu-atlantis/5 font-medium" : "hover:border-border-hover"
                  }`}
                >
                  <input type="radio" name="target" value={value} checked={target === value} onChange={() => setTarget(value)} className="accent-[#3ea0d9]" />
                  {label}
                </label>
              ))}
            </div>
            {target === "organisation" && (
              <SelectField
                label="Organisation"
                name="organisationId"
                value={organisationId ?? ""}
                onChange={(e) => setOrganisationId(e.target.value ? Number(e.target.value) : null)}
                className="sm:max-w-sm"
              >
                <option value="" disabled>
                  Choisir…
                </option>
                {options!.organisations.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.name}
                  </option>
                ))}
              </SelectField>
            )}
            {target === "funds" &&
              (groups.length === 0 ? (
                <Note>Vous ne gérez aucune gamme : vous ne pouvez cibler que tout le monde ou une organisation.</Note>
              ) : (
                <div className="form-surface flex max-h-64 flex-col gap-1 overflow-y-auto p-3">
                  {groups.map((g) => (
                    <label key={g.key} className="flex min-h-9 cursor-pointer items-start gap-2 py-1 text-sm">
                      <input type="checkbox" checked={chosen(g)} onChange={() => toggleGroup(g)} className="mt-0.5 h-4 w-4 shrink-0 accent-bleu-atlantis" />
                      <span className="min-w-0">
                        <span className="font-medium">{g.isRange ? `Gamme ${g.name}` : g.name}</span>
                        <span className="block text-xs text-content-muted">
                          {g.isRange ? g.funds.map((f) => f.name).join(" · ") : "Fonds sans gamme"}
                        </span>
                      </span>
                    </label>
                  ))}
                </div>
              ))}
          </>
        )}
        <p className="text-sm" aria-live="polite">
          {audience === null ? null : audience === 0 ? (
            <span className="text-theme-error">Personne n'est concerné aujourd'hui : elle ne pourra pas être publiée.</span>
          ) : (
            <span>
              <strong className="tabular-nums">{audience}</strong> destinataire{audience > 1 ? "s" : ""} aujourd'hui.
            </span>
          )}
        </p>
      </fieldset>

      <div className="grid gap-4 sm:grid-cols-2 sm:items-end">
        <SelectField label="Type" name="category" value={category} onChange={(e) => setCategory(e.target.value as Category)}>
          {CATEGORIES.map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </SelectField>
        <label className="flex min-h-10 items-center gap-2 text-sm">
          <input type="checkbox" checked={sendEmail} onChange={(e) => setSendEmail(e.target.checked)} className="h-4 w-4 shrink-0 accent-bleu-atlantis" />
          Prévenir aussi les destinataires par e-mail
        </label>
      </div>

      <div className="flex flex-col-reverse gap-2 sm:flex-row sm:items-center sm:justify-end">
        <span className="text-xs text-content-muted sm:mr-auto">Rien ne part avant « Publier » : vous verrez d'abord la publication telle que la liront ses destinataires.</span>
        <ButtonLink href={cancelHref} variant="outlined" className="sm:w-auto">
          Annuler
        </ButtonLink>
        <Button type="submit" busy={busy} disabled={uploading}>
          Voir l'aperçu
        </Button>
      </div>
    </form>
  );
}
