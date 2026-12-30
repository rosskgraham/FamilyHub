// The views on the bottom bar, in order. Settings is the cog after them.
export const VIEWS = [
	{ href: '/', label: 'Today' },
	{ href: '/week', label: 'Week' },
	{ href: '/shopping', label: 'Shopping' },
	{ href: '/meals', label: 'Meals' },
	{ href: '/todos', label: 'To-dos' },
	{ href: '/chores', label: 'Chores' },
	{ href: '/energy', label: 'Energy' },
	{ href: '/car', label: 'Car' },
	{ href: '/games', label: 'Games' },
	{ href: '/ideas', label: 'Ideas' },
	{ href: '/photos', label: 'Photos' }
] as const;
