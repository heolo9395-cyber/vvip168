-- Never let the authoritative D09 betting issue fall behind a stored draw.
update public.secure_d09_rounds r
set current_issue = greatest(
      r.current_issue,
      coalesce((select max(d.issue) + 1 from public.secure_d09_draws d), r.current_issue)
    ),
    updated_at = clock_timestamp()
where r.game = 'digit09';
