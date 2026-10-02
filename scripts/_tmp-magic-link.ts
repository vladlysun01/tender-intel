import "dotenv/config";
import { createClient } from "@supabase/supabase-js";
import ws from "ws";

const admin = createClient(process.env.SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, {
  realtime: { transport: ws as any },
});

async function main() {
  const email = process.env.ADMIN_EMAILS?.split(",")[0]?.trim();
  if (!email) throw new Error("ADMIN_EMAILS не задано");
  const { data, error } = await admin.auth.admin.generateLink({
    type: "magiclink",
    email,
    options: { redirectTo: "https://tender-intel.com/desk" },
  });
  if (error) throw error;
  console.log(data.properties.action_link);
}
main();
