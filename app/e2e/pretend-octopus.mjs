// Loaded into the e2e Hub set up for a pretend Octopus account (PRETEND_OCTOPUS_URL in playwright.config.ts), before the
// Hub starts. It answers every request to Octopus itself, with made-up figures in the shape Octopus answered on
// 20 December 2026: an Intelligent Octopus Go tariff, ten costed days, and a latest statement with only a Gas charge and
// a payment, so This bill has a heading but no last-bill figure (AB#175). Nothing reaches Octopus.
const realFetch = globalThis.fetch;

/** The billing period starts on 17 October; the latest statement is the 34 days before it. */
const START = '2026-10-17';

/** Ten days Octopus has costed, 17 to 26 October: pence before VAT, labelled GBP, numbers as strings. */
const measurements = Array.from({ length: 10 }, (_, i) => {
	const day = `2026-10-${String(17 + i).padStart(2, '0')}`;
	/** @type {(type: string, label: string, value: string, pence: string) => object} */
	const stat = (type, label, value, pence) => ({ type, label, value, costExclTax: { estimatedAmount: pence } });
	return {
		node: {
			startAt: `${day}T00:00:00+01:00`,
			metaData: {
				statistics: [
					stat('CONSUMPTION_COST', 'Home peak', '9.0', '270.0'),
					stat('CONSUMPTION_COST', 'Home off peak', '4.5', '31.5'),
					stat('CONSUMPTION_COST', 'EV off peak', '15.0', '105.0'),
					stat('STANDING_CHARGE_COST', 'Standing charge', '1', '50.0')
				]
			}
		}
	};
});

/** @param {number} pence */
const gross = (pence) => ({ grossDetails: { amountAsMinorUnits: pence } });

/** @param {string} query */
function answer(query) {
	if (query.includes('obtainKrakenToken')) return { obtainKrakenToken: { token: 'e2e-pretend-token' } };
	if (query.includes('electricityAgreements'))
		return {
			account: {
				electricityAgreements: [
					{
						tariff: {
							displayName: 'Intelligent Octopus Go',
							productCode: 'IOG-E2E-PRETEND',
							unitRates: [{ value: 7 }, { value: 30 }, { value: 7 }],
							preVatStandingCharge: 50
						}
					}
				]
			}
		};
	if (query.includes('flexPlannedDispatches')) return { flexPlannedDispatches: [] };
	if (query.includes('completedDispatches')) return { devices: [], completedDispatches: [] };
	if (query.includes('stateOfCharge')) return { devices: [] };
	if (query.includes('currentBillingPeriodStartDate'))
		return {
			account: {
				billingOptions: { currentBillingPeriodStartDate: START },
				bills: {
					edges: [
						{
							node: {
								billType: 'STATEMENT',
								fromDate: '2026-09-13',
								toDate: '2026-10-16',
								transactions: {
									edges: [
										{
											node: {
												__typename: 'Charge',
												title: 'Gas',
												isReversed: false,
												amounts: gross(48000),
												isExport: false,
												consumption: { startDate: '2026-09-10', endDate: '2026-10-15' }
											}
										},
										{
											node: { __typename: 'Payment', title: 'Direct debit', isReversed: false, amounts: gross(-15000) }
										}
									]
								}
							}
						}
					]
				}
			}
		};
	if (query.includes('measurements')) return { account: { properties: [{ measurements: { edges: measurements } }] } };
	return null;
}

/** @type {typeof fetch} */
globalThis.fetch = async (input, init) => {
	const url = new URL(input instanceof Request ? input.url : String(input));
	if (!url.hostname.endsWith('octopus.energy')) return realFetch(input, init);
	const { query } = JSON.parse(String(init?.body ?? '{}'));
	const data = answer(query);
	return Response.json(data ? { data } : { errors: [{ message: 'The pretend Octopus has no answer for that' }] });
};
