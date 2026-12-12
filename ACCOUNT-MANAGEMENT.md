# Account management

Sign in as `appliance@szkc.test` and open **Accounts**. The main admin can edit customer names, phone numbers and addresses, and staff names, phone numbers and contact emails. The sign-in email is displayed separately. Customer profile edits through the storefront and the regular Customers screen continue to follow their existing permissions.

Deactivate an account to block sign-in and end its sessions. The account and its history remain available. Reactivation requires a fresh sign-in. The Accounts screen protects the Shop Admin account from deactivation and writes edits and status changes to the activity log.

## Deployment and recovery

Apply the account profiles migration before deploying against relational Supabase. The Shop Admin uses the existing SZKC_MANAGER_PASSWORD. Central SSO sessions retain Manager access. Sign out and back in directly to gain Accounts access. The deployment maintainer owns password recovery and rotates SZKC_MANAGER_PASSWORD through the existing Worker secret or Node service environment.
