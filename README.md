# Question Bank

1. **Supabase:** create a project, open SQL Editor and run `supabase/schema.sql`.
2. Copy the project URL and publishable key into `public/config.js`.
3. **GitHub:** create a repository and upload the contents of this folder.
4. **Cloudflare:** Workers & Pages > Create > import your GitHub repository. Keep the project name `question-bank` and the deploy command `npx wrangler deploy`. Each push then redeploys.
5. **Supabase:** Authentication > URL Configuration: set Site URL to your live address followed by `/login.html`.

Add questions in the Supabase Table Editor.
Anyone can create an account. To limit access to your own students, turn off new sign-ups and invite them.
Supabase's built-in email sender is very limited; set up custom SMTP before real students sign up.

