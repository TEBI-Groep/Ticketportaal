-- Beheerder full create: allow uitvoerders to insert tickets with any melder,
-- and to seed the melder as a watcher (not only themselves).

-- Managers still must create as themselves; Beheerders may file on behalf of others.
drop policy if exists tickets_insert_manager_uitvoerder on public.tickets;
create policy tickets_insert_manager_uitvoerder
  on public.tickets for insert to authenticated
  with check (
    public.is_manager_or_uitvoerder()
    and (
      public.is_uitvoerder()
      or melder_id = auth.uid()
    )
  );

-- Beheerder may attach the chosen melder as watcher when creating on their behalf.
drop policy if exists ticket_watchers_insert_uitvoerder on public.ticket_watchers;
create policy ticket_watchers_insert_uitvoerder
  on public.ticket_watchers for insert to authenticated
  with check (
    public.is_uitvoerder()
    and public.can_view_ticket(ticket_id)
  );
