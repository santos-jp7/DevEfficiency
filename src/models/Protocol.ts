import {
    Model,
    InferAttributes,
    InferCreationAttributes,
    CreationOptional,
    ForeignKey,
    DataTypes,
    HasManyGetAssociationsMixin,
    HasManyCreateAssociationMixin,
    Association,
    NonAttribute,
    HasOneGetAssociationMixin,
} from 'sequelize'

import db from '../db'

import Protocol_product from './Protocol_product'
import Protocol_register from './Protocol_register'
import Receipts from './Receipts'
import Service_order from './Service_order'
import Subscription from './Subscription'
import BillingProtocol from './BillingProtocol'
import Client from './Client'
import Seller from './Seller'
import Payable from './Payable'
import Supplier from './Supplier'
import ProtocolInstallment from './ProtocolInstallment'

import protocolHooks from '../hooks/protocolHooks'

class Protocol extends Model<InferAttributes<Protocol>, InferCreationAttributes<Protocol>> {
    declare id: CreationOptional<number>

    declare status: CreationOptional<'Em aberto' | 'Liberado para pagamento' | 'Fechado' | 'Cancelado'>
    declare notes: CreationOptional<string>

    declare ServiceOrderId: ForeignKey<Service_order['id']>
    declare SubscriptionId: ForeignKey<Subscription['id']>
    // Lançamento avulso: sem OS/assinatura, o cliente fica direto no protocolo.
    declare ClientId: CreationOptional<ForeignKey<Client['id']> | null>
    declare SellerId: CreationOptional<ForeignKey<Seller['id']> | null>

    // Cobrança: 'Direto' = eu cobro o cliente; 'Comissão' = o fornecedor cobra o cliente e eu cobro a comissão do fornecedor.
    declare billing_mode: CreationOptional<'Direto' | 'Comissão'>
    declare CommissionSupplierId: CreationOptional<ForeignKey<Supplier['id']> | null>
    declare commission_percent: CreationOptional<number | null>
    declare commission_value: CreationOptional<number | null>
    declare commission_manual: CreationOptional<boolean>
    // Comissão + suporte: os serviços/despesas (registros) são cobrados direto do cliente (cobrança e NFS-e próprias);
    // só os produtos/licenças vão pelo fornecedor.
    declare commission_direct_services: CreationOptional<boolean>
    // Valor pago ao fornecedor/distribuidor informado na mão (ex.: ajustado depois de ganhar no CRM). Vazio = soma dos itens.
    declare supplier_total: CreationOptional<number | null>

    // Condição de pagamento: dias após a liberação (ex.: "15/30/60"); vazio = cobrança única pelas regras de sempre.
    // installments_manual = vencimentos/valores definidos à mão (ProtocolInstallment) em vez de calculados pela condição.
    declare payment_terms: CreationOptional<string | null>
    // Renovação anual com comissão informada na mão: o valor precisa ser revisto antes de liberar a cobrança.
    declare commission_review_pending: CreationOptional<boolean>
    declare installments_manual: CreationOptional<boolean>

    declare getService_order: HasOneGetAssociationMixin<Service_order>
    declare getSubscription: HasOneGetAssociationMixin<Subscription>

    declare getProtocol_registers: HasManyGetAssociationsMixin<Protocol_register>
    declare createProtocol_register: HasManyCreateAssociationMixin<Protocol_register, 'ProtocolId'>

    declare getProtocol_products: HasManyGetAssociationsMixin<Protocol_product>
    declare createProtocol_product: HasManyCreateAssociationMixin<Protocol_product, 'ProtocolId'>

    declare getReceipts: HasManyGetAssociationsMixin<Receipts>
    declare createReceipt: HasManyCreateAssociationMixin<Receipts, 'ProtocolId'>

    declare Protocol_registers: NonAttribute<Protocol_register[]>
    declare Protocol_products: NonAttribute<Protocol_product[]>
    declare Receipts: NonAttribute<Receipts[]>
    declare Subscription: NonAttribute<Subscription>

    declare static associations: {
        Protocol_registers: Association<Protocol, Protocol_register>
        Protocol_products: Association<Protocol, Protocol_product>
        Receipts: Association<Protocol, Receipts>
        Subscription: Association<Protocol, Subscription>
    }

    declare current_installment: CreationOptional<number>
    declare total_installments: CreationOptional<number>

    declare discount_value: CreationOptional<number>

    declare closedAt: CreationOptional<Date>

    declare createdAt: CreationOptional<Date>
    declare updatedAt: CreationOptional<Date>
}

Protocol.init(
    {
        id: {
            type: DataTypes.INTEGER.UNSIGNED,
            autoIncrement: true,
            primaryKey: true,
        },
        status: {
            type: DataTypes.ENUM,
            values: ['Em aberto', 'Liberado para pagamento', 'Fechado', 'Cancelado'],
            defaultValue: 'Em aberto',
        },
        notes: {
            type: DataTypes.TEXT,
        },
        current_installment: {
            type: DataTypes.INTEGER,
            allowNull: true,
        },
        total_installments: {
            type: DataTypes.INTEGER,
            allowNull: true,
        },
        discount_value: {
            type: DataTypes.DECIMAL(10, 2),
            allowNull: true,
            defaultValue: 0,
        },
        billing_mode: {
            type: DataTypes.ENUM,
            values: ['Direto', 'Comissão'],
            allowNull: false,
            defaultValue: 'Direto',
        },
        commission_percent: {
            type: DataTypes.DECIMAL(5, 2),
            allowNull: true,
            get() {
                const v = this.getDataValue('commission_percent')
                return v === null || v === undefined ? null : Number(v)
            },
        },
        commission_value: {
            type: DataTypes.DECIMAL(10, 2),
            allowNull: true,
            get() {
                const v = this.getDataValue('commission_value')
                return v === null || v === undefined ? null : Number(v)
            },
        },
        commission_manual: {
            type: DataTypes.BOOLEAN,
            allowNull: false,
            defaultValue: false,
        },
        commission_direct_services: {
            type: DataTypes.BOOLEAN,
            allowNull: false,
            defaultValue: false,
        },
        supplier_total: {
            type: DataTypes.DECIMAL(10, 2),
            allowNull: true,
            get() {
                const v = this.getDataValue('supplier_total')
                return v === null || v === undefined ? null : Number(v)
            },
        },
        payment_terms: {
            type: DataTypes.STRING(60),
            allowNull: true,
        },
        installments_manual: {
            type: DataTypes.BOOLEAN,
            allowNull: false,
            defaultValue: false,
        },
        commission_review_pending: {
            type: DataTypes.BOOLEAN,
            allowNull: false,
            defaultValue: false,
        },
        closedAt: DataTypes.DATE,
        createdAt: DataTypes.DATE,
        updatedAt: DataTypes.DATE,
    },
    {
        tableName: 'protocols',
        sequelize: db,
    },
)

Subscription.hasMany(Protocol, {
    onDelete: 'RESTRICT',
})
Protocol.belongsTo(Subscription)

Protocol.hasMany(Protocol_register, {
    onDelete: 'RESTRICT',
})

Protocol_register.belongsTo(Protocol)

Protocol.hasMany(Protocol_product, {
    onDelete: 'RESTRICT',
})

Protocol_product.belongsTo(Protocol)

Protocol.hasMany(Receipts, {
    onDelete: 'RESTRICT',
})

Receipts.belongsTo(Protocol)

Protocol.hasMany(BillingProtocol, {
    onDelete: 'RESTRICT',
})

BillingProtocol.belongsTo(Protocol)

// Protocol.belongsTo(Client) fica em Client.ts (evita dependência circular na carga dos modelos)
Protocol.belongsTo(Seller)
Protocol.belongsTo(Supplier, { as: 'CommissionSupplier', foreignKey: 'CommissionSupplierId' })

// Condição de pagamento: parcelas do protocolo e a cobrança de cada parcela.
Protocol.hasMany(ProtocolInstallment, { onDelete: 'CASCADE' })
ProtocolInstallment.belongsTo(Protocol)
ProtocolInstallment.hasMany(BillingProtocol)
BillingProtocol.belongsTo(ProtocolInstallment)

Protocol.hasMany(Payable)
Payable.belongsTo(Protocol)

Protocol.beforeSave(protocolHooks.beforeSave)
Protocol.afterUpdate(protocolHooks.afterUpdate)

export default Protocol
