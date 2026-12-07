import { Model, InferAttributes, InferCreationAttributes, CreationOptional, DataTypes, ForeignKey } from 'sequelize'

import db from '../db'
import Client from './Client'

// Empresa encontrada no GravityZone (filha da conta parceira), com a licença atual dela e o cliente daqui vinculado.
class BitdefenderCompany extends Model<InferAttributes<BitdefenderCompany>, InferCreationAttributes<BitdefenderCompany>> {
    declare id: CreationOptional<number>
    declare gravityzone_company_id: string
    declare name: string
    declare license_key: CreationOptional<string | null>
    declare total_slots: CreationOptional<number | null>
    declare used_slots: CreationOptional<number | null>
    declare expiresAt: CreationOptional<string | null>
    declare license_payload: CreationOptional<object | null>
    declare license_error: CreationOptional<string | null>
    // Vínculo sugerido pelo nome (match_source = 'auto') ou confirmado pela equipe ('manual').
    declare match_source: CreationOptional<'auto' | 'manual' | null>
    // Empresa marcada para ignorar (ex.: teste, conta interna).
    declare ignored: CreationOptional<boolean>
    declare discoveredAt: CreationOptional<Date | null>

    declare ClientId: CreationOptional<ForeignKey<Client['id']> | null>

    declare createdAt: CreationOptional<Date>
    declare updatedAt: CreationOptional<Date>
}

BitdefenderCompany.init(
    {
        id: { type: DataTypes.INTEGER.UNSIGNED, autoIncrement: true, primaryKey: true },
        gravityzone_company_id: { type: DataTypes.STRING(64), allowNull: false, unique: true },
        name: { type: DataTypes.STRING(255), allowNull: false },
        license_key: { type: DataTypes.STRING(128), allowNull: true },
        total_slots: { type: DataTypes.INTEGER.UNSIGNED, allowNull: true },
        used_slots: { type: DataTypes.INTEGER.UNSIGNED, allowNull: true },
        expiresAt: { type: DataTypes.DATEONLY, allowNull: true },
        license_payload: { type: DataTypes.JSON, allowNull: true },
        license_error: { type: DataTypes.STRING(500), allowNull: true },
        match_source: { type: DataTypes.ENUM('auto', 'manual'), allowNull: true },
        ignored: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
        discoveredAt: { type: DataTypes.DATE, allowNull: true },
        createdAt: DataTypes.DATE,
        updatedAt: DataTypes.DATE,
    },
    { tableName: 'bitdefender_companies', sequelize: db },
)

BitdefenderCompany.belongsTo(Client, { constraints: false })

export default BitdefenderCompany
