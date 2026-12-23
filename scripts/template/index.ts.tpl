import type { CourseModule } from '../../modules'

export default {
  title: __TITLE__,
  department: '__DEPT__',
  async register(api, db) {
    api.get('/summary', async () => {
      const result = await db.query('SELECT coalesce(sum(units_sold), 0)::int AS units FROM daily_metrics')
      return { units: result.rows[0].units }
    })
  },
} satisfies CourseModule
