-- Run this in the Supabase SQL Editor to enable rejection comments.
-- It adds the rejection comment field and updates the review function
-- so the comment is saved with the rejected application.

alter table public.applications
  add column if not exists reviewer_notes text;

create or replace function public.review_application(
  p_application_id uuid,
  p_status text,
  p_reviewer_notes text default null
)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null or not exists (
    select 1
    from public.admin_users
    where user_id = auth.uid()
      and is_active = true
  ) then
    raise exception 'Administrator access required';
  end if;

  if p_status is null or p_status not in ('pending', 'confirmed', 'rejected') then
    raise exception 'Invalid application status: %', p_status;
  end if;

  update public.applications
  set
    status = p_status,
    reviewer_notes = case
      when p_status = 'rejected' then nullif(btrim(p_reviewer_notes), '')
      else null
    end
  where id = p_application_id;

  if not found then
    raise exception 'Application not found';
  end if;
end;
$$;

revoke all on function public.review_application(uuid, text, text) from public, anon;
grant execute on function public.review_application(uuid, text, text) to authenticated;

-- Applications are now submitted through submit_application_with_documents.
-- Remove the obsolete RPC overloads so clients cannot use the old submission contract.
drop function if exists public.submit_application(
  uuid, text, text, text, integer, text, text, text, text, jsonb
);
drop function if exists public.submit_application(
  uuid, text, text, text, integer, text, text, text, text
);

notify pgrst, 'reload schema';
