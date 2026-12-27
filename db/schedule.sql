-- Calls the app every 5 minutes so reminders, retries and polling happen by themselves.
-- Run once on the database. Change the address if the app moves.
create extension if not exists pg_cron;
create extension if not exists pg_net;
select cron.schedule('ndr-tick', '*/5 * * * *', $$
  select net.http_post(
    url := 'https://dellivery-ndr-rescue-lemon-two.vercel.app/api/cron/tick',
    timeout_milliseconds := 60000
  );
$$);
