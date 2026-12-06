import { ModelStatic, Model } from 'sequelize'

import Address from '../models/Address'
import BankAccount from '../models/BankAccount'
import BankTransfer from '../models/BankTransfer'
import Billing from '../models/Billing'
import BillingProtocol from '../models/BillingProtocol'
import Check from '../models/Check'
import Client from '../models/Client'
import Contact from '../models/Contact'
import CostCenter from '../models/CostCenter'
import Os_entry from '../models/Os_entry'
import Payable from '../models/Payable'
import Product from '../models/Product'
import Project from '../models/Project'
import Protocol from '../models/Protocol'
import Protocol_product from '../models/Protocol_product'
import Protocol_register from '../models/Protocol_register'
import Receipts from '../models/Receipts'
import Reimbursement from '../models/Reimbursement'
import Service_order from '../models/Service_order'
import SlaLevel from '../models/SlaLevel'
import Subproject from '../models/Subproject'
import Subscription from '../models/Subscription'
import Supplier from '../models/Supplier'
import Lead from '../models/Lead'
import Opportunity from '../models/Opportunity'
import CrmActivity from '../models/CrmActivity'

export type Action = 'list' | 'get' | 'create' | 'update' | 'delete'

export type Resource = {
    name: string
    path: string
    description: string
    actions: Action[]
    model: ModelStatic<Model>
    queryHelp?: string
}

const CRUD: Action[] = ['list', 'get', 'create', 'update', 'delete']
const NO_DELETE: Action[] = ['list', 'get', 'create', 'update']

export const resources: Resource[] = [
    { name: 'clients', path: '/clients', description: 'Clientes', actions: NO_DELETE, model: Client },
    { name: 'contacts', path: '/contacts', description: 'Contatos de clientes', actions: CRUD, model: Contact },
    { name: 'addresses', path: '/addresses', description: 'Endereços de clientes', actions: CRUD, model: Address },
    {
        name: 'projects',
        path: '/projects',
        description: 'Projetos vinculados a clientes',
        actions: NO_DELETE,
        model: Project,
        queryHelp: 'filter',
    },
    { name: 'subprojects', path: '/subprojects', description: 'Subprojetos', actions: CRUD, model: Subproject },
    {
        name: 'service_orders',
        path: '/os',
        description: 'Ordens de serviço (OS)',
        actions: NO_DELETE,
        model: Service_order,
        queryHelp: 'filter (last_three), ClientId, status, page, limit',
    },
    {
        name: 'os_entries',
        path: '/os-entries',
        description: 'Apontamentos de horas das ordens de serviço',
        actions: CRUD,
        model: Os_entry,
        queryHelp: 'serviceOrderId, status',
    },
    {
        name: 'protocols',
        path: '/protocols',
        description:
            "Protocolos financeiros (acordo por OS, assinatura ou avulso). billing_mode 'Comissão': o fornecedor (CommissionSupplierId) cobra o cliente e a cobrança gerada é a da comissão contra o fornecedor; commission_value informado fixa o valor (senão é commission_percent sobre o total líquido, ou sobre supplier_total quando o valor pago ao fornecedor foi informado na mão); commission_direct_services=true (Comissão + suporte) cobra os registros (suporte) direto do cliente numa segunda cobrança/NFS-e",
        actions: ['list', 'get', 'update'],
        model: Protocol,
        queryHelp: 'ClientId, status, page, limit',
    },
    {
        name: 'protocol_registers',
        path: '/protocols/registers',
        description: 'Itens de serviço dos protocolos',
        actions: CRUD,
        model: Protocol_register,
    },
    {
        name: 'protocol_products',
        path: '/protocols/products',
        description: 'Produtos vinculados aos protocolos',
        actions: CRUD,
        model: Protocol_product,
    },
    {
        name: 'protocol_receipts',
        path: '/protocols/receipts',
        description: 'Recebimentos (pagamentos) dos protocolos',
        actions: CRUD,
        model: Receipts,
    },
    {
        name: 'subscriptions',
        path: '/subscriptions',
        description: 'Assinaturas recorrentes (mensal/anual)',
        actions: NO_DELETE,
        model: Subscription,
        queryHelp: 'ClientId, complete',
    },
    {
        name: 'billings',
        path: '/billings',
        description: 'Cobranças (consolidação de protocolos em faturas por cliente; ou, com SupplierId, cobrança de comissão ao fornecedor em protocolos por comissão)',
        actions: CRUD,
        model: Billing,
        queryHelp: 'startDate, endDate (YYYY-MM-DD), ClientId, SupplierId, limit',
    },
    {
        name: 'billing_protocols',
        path: '/billing-protocols',
        description: 'Vínculo entre cobrança e protocolo',
        actions: ['update'],
        model: BillingProtocol,
    },
    {
        name: 'products',
        path: '/products',
        description: 'Catálogo de produtos/serviços',
        actions: NO_DELETE,
        model: Product,
    },
    {
        name: 'suppliers',
        path: '/suppliers',
        description: 'Fornecedores (default_commission_percent e commission_payment_days valem para protocolos por comissão)',
        actions: CRUD,
        model: Supplier,
    },
    { name: 'cost_centers', path: '/cost-centers', description: 'Centros de custo', actions: CRUD, model: CostCenter },
    {
        name: 'bank_accounts',
        path: '/bank-accounts',
        description: 'Contas bancárias',
        actions: CRUD,
        model: BankAccount,
    },
    {
        name: 'bank_transfers',
        path: '/bank-transfers',
        description: 'Transferências entre contas bancárias',
        actions: ['list', 'get', 'create'],
        model: BankTransfer,
    },
    {
        name: 'payables',
        path: '/payables',
        description: 'Contas a pagar',
        actions: CRUD,
        model: Payable,
        queryHelp: 'startDate, endDate (YYYY-MM-DD), supplier, costCenter',
    },
    {
        name: 'reimbursements',
        path: '/reimbursements',
        description: 'Reembolsos',
        actions: ['get', 'create', 'delete'],
        model: Reimbursement,
    },
    { name: 'checks', path: '/checks', description: 'Checagens', actions: CRUD, model: Check },
    {
        name: 'sla_levels',
        path: '/sla-levels',
        description: 'Níveis de SLA',
        actions: ['list', 'create', 'update', 'delete'],
        model: SlaLevel,
    },
    {
        name: 'crm_leads',
        path: '/crm/leads',
        description: 'CRM: leads (pessoa/empresa que ainda não é cliente; ClientId quando já é de um cliente)',
        actions: CRUD,
        model: Lead,
        queryHelp: 'q, status (Ativo|Convertido|Descartado), source, SellerId',
    },
    {
        name: 'crm_opportunities',
        path: '/crm/opportunities',
        description:
            'CRM: oportunidades (negócios) de um lead (LeadId) ou cliente (ClientId). Para mudar a etapa use crm_opportunity_stage; para ganhar e gerar cliente/OS/protocolo use crm_opportunity_win',
        actions: CRUD,
        model: Opportunity,
        queryHelp: 'status (open|closed|all, padrão open), SellerId, source, LeadId, ClientId, SourceServiceOrderId, UserId, mine (1 = do usuário logado), q. Cada item traz protocol_value (valor real), idle_days e stale (parada)',
    },
    {
        name: 'crm_activities',
        path: '/crm/activities',
        description:
            'CRM: atividades e follow-ups (ligação, reunião, e-mail, WhatsApp, tarefa, nota) ligadas a lead, oportunidade ou cliente. Follow-up = due_at sem done_at; para concluir envie update com data { done: true }',
        actions: CRUD,
        model: CrmActivity,
        queryHelp: 'LeadId, OpportunityId, ClientId, pending (true)',
    },
]

const IGNORED_FIELDS = ['id', 'createdAt', 'updatedAt', 'deletedAt']

// Descreve os campos do model para a IA saber o que enviar em create/update
export function describeFields(model: ModelStatic<Model>): string {
    const attributes = model.getAttributes()

    return Object.entries(attributes)
        .filter(([name]) => !IGNORED_FIELDS.includes(name))
        .map(([name, attr]: [string, any]) => {
            const type = attr.type?.key || String(attr.type)
            const values = attr.values ? `(${attr.values.join('|')})` : ''
            const required = attr.allowNull === false && attr.defaultValue === undefined ? '*' : ''

            return `${name}${required}: ${type}${values}`
        })
        .join(', ')
}
