import { Model, InferAttributes, InferCreationAttributes, CreationOptional, DataTypes, ForeignKey } from 'sequelize'

import db from '../db'
import Client from './Client'
import Subscription from './Subscription'
import BitdefenderLicenseType from './BitdefenderLicenseType'

// Disponível = licença comprada e guardada ("em estoque") para ativar quando a atual vencer (ex.: 36 + 12 meses).
export const BITDEFENDER_LICENSE_STATUSES = ['Ativa', 'Disponível', 'Suspensa', 'Expirada', 'Cancelada'] as const
export type BitdefenderLicenseStatus = (typeof BITDEFENDER_LICENSE_STATUSES)[number]

// Licença Bitdefender de um cliente. "quantity" é o que foi contratado; "used" o que está em uso
// (manual hoje, vindo do GravityZone depois). Disponível = quantity - used.
class BitdefenderLicense extends Model<InferAttributes<BitdefenderLicense>, InferCreationAttributes<BitdefenderLicense>> {
    declare id: CreationOptional<number>
    declare description: CreationOptional<string | null>
    declare license_key: CreationOptional<string | null>
    declare quantity: number
    declare used: CreationOptional<number>
    declare status: CreationOptional<BitdefenderLicenseStatus>
    declare startsAt: CreationOptional<string | null>
    // Vazio enquanto a licença está Disponível (ainda não ativada); calculado na ativação por duration_months.
    declare expiresAt: CreationOptional<string | null>
    // Vigência em meses (12, 24, 36...), usada para calcular o vencimento ao ativar.
    declare duration_months: CreationOptional<number | null>
    // Quando a licença Disponível foi ativada.
    declare activatedAt: CreationOptional<Date | null>
    declare auto_renew: CreationOptional<boolean>
    declare notes: CreationOptional<string | null>

    // Origem do registro e campos da integração com o GravityZone (Cloud API, JSON-RPC).
    declare source: CreationOptional<'Manual' | 'GravityZone'>
    declare gravityzone_company_id: CreationOptional<string | null>
    declare gravityzone_license_key: CreationOptional<string | null>
    declare gravityzone_synced_at: CreationOptional<Date | null>
    declare gravityzone_payload: CreationOptional<object | null>
    // Último erro da sincronização (null quando a última deu certo).
    declare gravityzone_last_error: CreationOptional<string | null>

    declare ClientId: ForeignKey<Client['id']>
    declare BitdefenderLicenseTypeId: ForeignKey<BitdefenderLicenseType['id']>
    declare SubscriptionId: CreationOptional<ForeignKey<Subscription['id']> | null>

    declare createdAt: CreationOptional<Date>
    declare updatedAt: CreationOptional<Date>
}

BitdefenderLicense.init(
    {
        id: { type: DataTypes.INTEGER.UNSIGNED, autoIncrement: true, primaryKey: true },
        description: { type: DataTypes.STRING(255), allowNull: true },
        license_key: { type: DataTypes.STRING(128), allowNull: true },
        quantity: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false, defaultValue: 1 },
        used: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false, defaultValue: 0 },
        status: { type: DataTypes.ENUM(...BITDEFENDER_LICENSE_STATUSES), allowNull: false, defaultValue: 'Ativa' },
        startsAt: { type: DataTypes.DATEONLY, allowNull: true },
        expiresAt: { type: DataTypes.DATEONLY, allowNull: true },
        duration_months: { type: DataTypes.INTEGER.UNSIGNED, allowNull: true },
        activatedAt: { type: DataTypes.DATE, allowNull: true },
        auto_renew: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
        notes: { type: DataTypes.TEXT, allowNull: true },
        source: { type: DataTypes.ENUM('Manual', 'GravityZone'), allowNull: false, defaultValue: 'Manual' },
        gravityzone_company_id: { type: DataTypes.STRING(64), allowNull: true },
        gravityzone_license_key: { type: DataTypes.STRING(128), allowNull: true },
        gravityzone_synced_at: { type: DataTypes.DATE, allowNull: true },
        gravityzone_payload: { type: DataTypes.JSON, allowNull: true },
        gravityzone_last_error: { type: DataTypes.STRING(500), allowNull: true },
        createdAt: DataTypes.DATE,
        updatedAt: DataTypes.DATE,
    },
    { tableName: 'bitdefender_licenses', sequelize: db },
)

BitdefenderLicense.belongsTo(Client, { onDelete: 'RESTRICT' })
Client.hasMany(BitdefenderLicense)
BitdefenderLicense.belongsTo(BitdefenderLicenseType, { onDelete: 'RESTRICT' })
BitdefenderLicenseType.hasMany(BitdefenderLicense)
BitdefenderLicense.belongsTo(Subscription)

export default BitdefenderLicense
