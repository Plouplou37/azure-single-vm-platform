import { roleBadge, RoleBadge, type User } from "@/entities/user";
import { EmailPreferences } from "@/features/email-preferences";
import { apiGet } from "@/shared/api/server";
import { Card, Note, PageHeader } from "@/shared/ui";

type Profile = { email: string; name: string; organisation: string | null; newsletter: boolean; requestEmails: boolean };

// The signed-in person's own page: who they are, and which e-mails they want (those about conseils,
// the publications; the account e-mails are always sent)
export async function AccountPage({ user }: { user: User }) {
  const profile = await apiGet<Profile>("/profile");
  return (
    <>
      <PageHeader title="Mon compte" />
      <div className="grid max-w-4xl gap-5 lg:grid-cols-2 lg:items-start">
        <Card title="Identité" rail>
          <dl className="flex flex-col gap-3 text-sm">
            <div className="flex flex-col gap-0.5">
              <dt className="eyebrow">Nom</dt>
              <dd>{profile?.name || "—"}</dd>
            </div>
            <div className="flex flex-col gap-0.5">
              <dt className="eyebrow">Adresse e-mail</dt>
              <dd className="break-all">{profile?.email ?? user.email}</dd>
            </div>
            <div className="flex flex-col gap-0.5">
              <dt className="eyebrow">Organisation</dt>
              <dd>{profile?.organisation ?? "Aucune"}</dd>
            </div>
            {roleBadge(user) && (
              <div>
                <RoleBadge>{roleBadge(user)}</RoleBadge>
              </div>
            )}
          </dl>
          <Note className="text-xs">Pour changer de nom, adressez-vous à un administrateur.</Note>
        </Card>

        <Card title="E-mails">
          {profile ? (
            <EmailPreferences
              newsletter={profile.newsletter}
              requestEmails={profile.requestEmails}
              showRequests={!user.isAdmin && !user.isAuditor}
              readOnly={user.isAuditor}
            />
          ) : (
            <Note>Indisponible pour l'instant : réessayez dans un instant.</Note>
          )}
          <Note className="text-xs">Les e-mails d'activation du compte et de nouveau mot de passe sont toujours envoyés.</Note>
          {user.isAuditor && <Note className="text-xs">Compte auditeur : lecture seule.</Note>}
        </Card>
      </div>
    </>
  );
}
