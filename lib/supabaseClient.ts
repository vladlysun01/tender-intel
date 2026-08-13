import { createClient } from "@supabase/supabase-js";

// Публічний anon-ключ — безпечно показувати в браузері, на відміну від
// service_role, який використовують лише скрипти синхронізації.
export const supabase = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!
);
