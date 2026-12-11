import { dbAll } from '../../utils/dbHelpers.js';

/**
 * Predefined hikes, ordered by name, each with its passage points in the order of the route:
 * [{ templateId, name, destination, route, passages: [name] }]
 */
export const getHikeTemplates = async () => {
    const templateRows = await dbAll(`
        SELECT
            template_id AS templateId,
            name,
            destination,
            route
        FROM hike_templates
        ORDER BY name COLLATE NOCASE ASC, template_id ASC
    `);

    const passageRows = await dbAll(`
        SELECT template_id AS templateId, name
        FROM hike_template_passages
        ORDER BY template_id ASC, position ASC
    `);

    const passagesByTemplateId = new Map();
    for (const passage of passageRows) {
        if (!passagesByTemplateId.has(passage.templateId)) {
            passagesByTemplateId.set(passage.templateId, []);
        }
        passagesByTemplateId.get(passage.templateId).push(passage.name);
    }

    return templateRows.map(template => ({
        ...template,
        passages: passagesByTemplateId.get(template.templateId) ?? []
    }));
};