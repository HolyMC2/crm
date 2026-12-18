import { expect, Page, test } from '@playwright/test'
import { DealsPage, LeadsPage } from '../pages'
import {
	buildLead,
	cleanupE2ERecords,
	DEAL_DOCTYPE,
	getList,
	LEAD_DOCTYPE,
	uniqueSuffix,
} from '../helpers'

async function expectNoHorizontalOverflow(page: Page, routeLabel: string) {
	const metrics = await page.evaluate(() => ({
		innerWidth: window.innerWidth,
		scrollWidth: document.documentElement.scrollWidth,
	}))
	expect(metrics.innerWidth, `${routeLabel}: expected phone viewport`).toBeLessThanOrEqual(414)
	expect(
		metrics.scrollWidth,
		`${routeLabel}: horizontal overflow (${metrics.scrollWidth}px > ${metrics.innerWidth}px)`,
	).toBeLessThanOrEqual(metrics.innerWidth + 1)
}

test.describe('Phone viewport worker journeys (390x844)', () => {
	test.afterAll(async ({ request }) => {
		await cleanupE2ERecords(request)
	})

	test('creates a lead and opens its detail screen without horizontal overflow', async ({
		page,
		request,
	}) => {
		const lead = buildLead()
		const leads = new LeadsPage(page)

		await leads.goto()
		await expectNoHorizontalOverflow(page, '/crm/leads')

		await leads.openCreateModal()
		await expectNoHorizontalOverflow(page, '/crm/leads create dialog')
		await leads.createLead(lead)

		let leadName = ''
		await expect
			.poll(async () => {
				const rows = await getList(request, LEAD_DOCTYPE, {
					filters: { email: lead.email },
					fields: ['name'],
				})
				leadName = rows[0]?.name || ''
				return rows.length
			})
			.toBeGreaterThan(0)

		await page.goto(`/crm/leads/${leadName}`)
		await page.waitForLoadState('networkidle')
		await expectNoHorizontalOverflow(page, `/crm/leads/${leadName}`)
	})

	test('creates a deal from the deals list without horizontal overflow', async ({
		page,
		request,
	}) => {
		const email = `e2e-mobile-deal-${uniqueSuffix()}@example.com`
		const deals = new DealsPage(page)

		await deals.goto()
		await expectNoHorizontalOverflow(page, '/crm/deals')

		await deals.openCreateModal()
		await expectNoHorizontalOverflow(page, '/crm/deals create dialog')
		await deals.createDeal(email)

		await expect
			.poll(async () => {
				const rows = await getList(request, DEAL_DOCTYPE, {
					filters: { email },
					fields: ['name'],
				})
				return rows.length
			})
			.toBeGreaterThan(0)
	})
})
