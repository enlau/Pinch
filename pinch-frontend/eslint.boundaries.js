import path from 'node:path'

const root = path.resolve('src')

export default {
  rules: {
    dependencies: {
      meta: {
        type: 'problem',
        schema: [],
        messages: { invalid: 'Import violates the architecture boundary: {{reason}}.' },
      },
      create(context) {
        const source = path.relative(root, context.filename).split(path.sep).join('/')
        return {
          ImportDeclaration(node) {
            const specifier = node.source.value
            if (typeof specifier !== 'string') return
            const resolved = specifier.startsWith('@/')
              ? path.resolve(root, specifier.slice(2))
              : specifier.startsWith('.')
                ? path.resolve(path.dirname(context.filename), specifier)
                : null
            const target = resolved ? path.relative(root, resolved).split(path.sep).join('/') : ''
            let reason = ''
            if (source.startsWith('shared/') && /^(features|components|app|routes)\//.test(target))
              reason = 'shared cannot import upper layers'
            if (source.startsWith('components/') && /^(features|app|routes)\//.test(target))
              reason = 'generic components cannot import features or composition'
            if (source.startsWith('features/') && /^(app|routes)\//.test(target))
              reason = 'features cannot import application composition'
            if (
              /^features\/[^/]+\/(model|compiler|engine)\//.test(source) &&
              /^(react|react-dom)(\/|$)/.test(specifier)
            )
              reason = 'pure models and compilers cannot import React'
            const feature = source.match(/^features\/([^/]+)\//)?.[1]
            const targetFeature = target.match(/^features\/([^/]+)\//)?.[1]
            if (feature && targetFeature && feature !== targetFeature && feature !== 'workspace') {
              const allowedDomainDependency =
                (feature === 'tabs' && /features\/(requests|responses)\/model\//.test(target)) ||
                (feature === 'requests' && /features\/variables\/(engine|model)\//.test(target))
              if (!allowedDomainDependency)
                reason = 'cross-feature orchestration belongs in workspace'
            }
            if (reason)
              context.report({ node: node.source, messageId: 'invalid', data: { reason } })
          },
        }
      },
    },
  },
}
