import { Model, InferAttributes, InferCreationAttributes, CreationOptional, DataTypes } from 'sequelize'

import db from '../db'

// Catálogo dos tipos de licença Bitdefender (ex.: GravityZone Business Security, Premium, EDR, Email Security...).
class BitdefenderLicenseType extends Model<InferAttributes<BitdefenderLicenseType>, InferCreationAttributes<BitdefenderLicenseType>> {
    declare id: CreationOptional<number>
    declare name: string
    declare description: CreationOptional<string | null>
    // Código/SKU do produto no catálogo Bitdefender/distribuidor.
    declare sku: CreationOptional<string | null>
    // Unidade de contagem: endpoints, caixas de e-mail, servidores, usuários...
    declare unit: CreationOptional<string>
    // Identificador do produto na API do GravityZone (para casar licenças na sincronização).
    declare gravityzone_product_code: CreationOptional<string | null>
    declare active: CreationOptional<boolean>

    declare createdAt: CreationOptional<Date>
    declare updatedAt: CreationOptional<Date>
}

BitdefenderLicenseType.init(
    {
        id: { type: DataTypes.INTEGER.UNSIGNED, autoIncrement: true, primaryKey: true },
        name: { type: DataTypes.STRING(128), allowNull: false },
        description: { type: DataTypes.TEXT, allowNull: true },
        sku: { type: DataTypes.STRING(64), allowNull: true },
        unit: { type: DataTypes.STRING(32), allowNull: false, defaultValue: 'endpoints' },
        gravityzone_product_code: { type: DataTypes.STRING(64), allowNull: true },
        active: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true },
        createdAt: DataTypes.DATE,
        updatedAt: DataTypes.DATE,
    },
    { tableName: 'bitdefender_license_types', sequelize: db },
)

export default BitdefenderLicenseType
