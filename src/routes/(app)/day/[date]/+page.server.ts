// A past day is Today with a date (/?day=): old links and bookmarks go there.
import { redirect } from '@sveltejs/kit';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = ({ params }) => redirect(303, `/?day=${params.date}`);
