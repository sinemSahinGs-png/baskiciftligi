update public.lil_disc_albums
set name = 'Manifest', updated_at = now()
where id = 'gece-dansi'
  and name in ('Manifesto', 'Manifessto');
