// Prints the billing tables SQL for one app's schema and billing role.
//
//   node --import tsx lib/payments/cli/billing-sql.ts vidlash vidlash_billing

import { billingTablesSql } from "../postgres-store";

const [schema, role] = process.argv.slice(2);
if (!schema || !role) {
  console.error("Usage: billing-sql <schema> <role>");
  process.exit(2);
}
process.stdout.write(billingTablesSql(schema, role));
