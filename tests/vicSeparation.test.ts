import { test, expect } from "bun:test";
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";

const migrationPath = new URL("../selfhost/vic-separation.sql", import.meta.url);

test("vic separation keeps legacy rows DE/web, validates region/source and stores pipeline stamps", async () => {
  const db = new PGlite();
  await db.exec(`
    CREATE TABLE public.applications(
      id uuid DEFAULT gen_random_uuid() PRIMARY KEY,
      email text NOT NULL, first_name text NOT NULL, last_name text NOT NULL, phone text NOT NULL,
      message text, status text DEFAULT 'pending' NOT NULL,
      meeting_requested_at timestamptz,
      created_at timestamptz DEFAULT now() NOT NULL
    );
    INSERT INTO public.applications(email, first_name, last_name, phone)
    VALUES('legacy@example.test', 'Alt', 'Bestand', '+49 170 111 222');
  `);
  await db.exec(readFileSync(migrationPath, "utf8"));

  // Bestandsbewerbungen bleiben DE/Web ohne Land.
  const legacy = await db.query<{ region: string; source: string; country: string | null }>(
    `SELECT region, source, country FROM public.applications WHERE email='legacy@example.test'`
  );
  expect(legacy.rows[0]).toEqual({ region: "de", source: "web", country: null });

  // Non-DE-Telegram-Lead wird vollständig gespeichert.
  await db.exec(`
    INSERT INTO public.applications(email, first_name, last_name, phone, source, region, country)
    VALUES('vic@example.test', 'Ana', 'Vicente', '+351 912 000 000', 'telegram', 'non_de', 'Portugal')
  `);
  const vic = await db.query<{ region: string; source: string; country: string }>(
    `SELECT region, source, country FROM public.applications WHERE email='vic@example.test'`
  );
  expect(vic.rows[0]).toEqual({ region: "non_de", source: "telegram", country: "Portugal" });

  // Undefinierte Region/Quelle werden abgelehnt.
  await expect(db.exec(`
    INSERT INTO public.applications(email, first_name, last_name, phone, region)
    VALUES('bad@example.test', 'A', 'B', '1', 'eu')
  `)).rejects.toThrow();
  await expect(db.exec(`
    INSERT INTO public.applications(email, first_name, last_name, phone, source)
    VALUES('bad2@example.test', 'A', 'B', '1', 'whatsapp')
  `)).rejects.toThrow();

  // Pipeline-Stempel (Anruf + Termin-Link) sind setzbar und wieder entfernbar.
  await db.exec(`UPDATE public.applications SET called_at = now(), calendly_sent_at = now() WHERE email='vic@example.test'`);
  const stamped = await db.query<{ called: boolean; link: boolean }>(
    `SELECT called_at IS NOT NULL AS called, calendly_sent_at IS NOT NULL AS link FROM public.applications WHERE email='vic@example.test'`
  );
  expect(stamped.rows[0]).toEqual({ called: true, link: true });
  await db.exec(`UPDATE public.applications SET called_at = NULL WHERE email='vic@example.test'`);
  const unstamped = await db.query<{ called: boolean }>(
    `SELECT called_at IS NOT NULL AS called FROM public.applications WHERE email='vic@example.test'`
  );
  expect(unstamped.rows[0]).toEqual({ called: false });

  // Migration ist idempotent (mehrfache Ausführung im Browser erlaubt).
  await db.exec(readFileSync(migrationPath, "utf8"));
  const afterRerun = await db.query<{ count: number }>(`SELECT count(*)::integer AS count FROM public.applications`);
  expect(afterRerun.rows[0]?.count).toBe(2);
});