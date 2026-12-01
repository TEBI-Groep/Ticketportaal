import type { Metadata } from "next";
import { Suspense } from "react";
import { NieuwTicketForm } from "@/components/NieuwTicketForm";
import { requireUser } from "@/data/auth";
import {
  listDepartments,
  listUsers,
  listUitvoerders,
} from "@/data/users";

export const metadata: Metadata = {
  title: "Ticket aanmaken",
};

async function NieuwTicketContent() {
  const user = await requireUser();
  const canCreate = user.rol === "manager" || user.rol === "uitvoerder";
  const isBeheerder = user.rol === "uitvoerder";

  // Beheerder needs melder + eigenaar lists; managers only need departments.
  const [departments, users, uitvoerders] = await Promise.all([
    listDepartments(),
    isBeheerder ? listUsers() : Promise.resolve([]),
    isBeheerder ? listUitvoerders() : Promise.resolve([]),
  ]);

  // Melder select: active accounts only (same idea as IT detail).
  const melders = users.filter((u) => u.actief);

  return (
    <>
      <header className="page-header">
        <h1>Ticket aanmaken</h1>
        <p>
          {isBeheerder
            ? "Beschrijf wat er speelt en vul direct alle Beheerder-velden in (status, melder, eigenaar, streefdatum, omvang)."
            : "Beschrijf kort wat er speelt. Verplichte velden: onderwerp, omschrijving, afdeling(en), type, systeem en prioriteit."}
        </p>
      </header>

      <NieuwTicketForm
        departments={departments}
        defaultAfdelingen={user.afdelingen}
        defaultBedrijf={user.bedrijf}
        canCreate={canCreate}
        isBeheerder={isBeheerder}
        currentUserId={user.id}
        melders={melders}
        uitvoerders={uitvoerders}
      />
    </>
  );
}

/** Create form — managers and uitvoerders insert into Supabase. */
export default function NieuwTicketPage() {
  return (
    <div className="page">
      <Suspense fallback={<p className="form-hint">Formulier laden…</p>}>
        <NieuwTicketContent />
      </Suspense>
    </div>
  );
}
