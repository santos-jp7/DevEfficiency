import { Model, InferAttributes, InferCreationAttributes, CreationOptional, DataTypes, ForeignKey } from 'sequelize'

import db from '../db'
import BitdefenderLicense from './BitdefenderLicense'
import Ticket from './Ticket'

// Alerta de vencimento já disparado (um por licença × vencimento × marco de dias). Também é a notificação
// exibida no sistema até ser marcada como lida. Guardar o vencimento faz a renovação reiniciar os marcos.
class BitdefenderAlert extends Model<InferAttributes<BitdefenderAlert>, InferCreationAttributes<BitdefenderAlert>> {
    declare id: CreationOptional<number>
    declare days_before: number
    declare expiresAt: string
    declare message: string
    declare email_sent: CreationOptional<boolean>
    declare read_at: CreationOptional<Date | null>

    declare BitdefenderLicenseId: ForeignKey<BitdefenderLicense['id']>
    declare TicketId: CreationOptional<ForeignKey<Ticket['id']> | null>

    declare createdAt: CreationOptional<Date>
    declare updatedAt: CreationOptional<Date>
}

BitdefenderAlert.init(
    {
        id: { type: DataTypes.INTEGER.UNSIGNED, autoIncrement: true, primaryKey: true },
        days_before: { type: DataTypes.INTEGER, allowNull: false },
        expiresAt: { type: DataTypes.DATEONLY, allowNull: false },
        message: { type: DataTypes.STRING(500), allowNull: false },
        email_sent: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
        read_at: { type: DataTypes.DATE, allowNull: true },
        createdAt: DataTypes.DATE,
        updatedAt: DataTypes.DATE,
    },
    {
        tableName: 'bitdefender_alerts',
        sequelize: db,
        indexes: [{ unique: true, fields: ['BitdefenderLicenseId', 'expiresAt', 'days_before'], name: 'bd_alert_unique' }],
    },
)

BitdefenderAlert.belongsTo(BitdefenderLicense, { onDelete: 'CASCADE' })
BitdefenderLicense.hasMany(BitdefenderAlert)
BitdefenderAlert.belongsTo(Ticket)



// Chamados ligados à licença (renovação automática ou abertos manualmente pela tela da licença).
Ticket.belongsTo(BitdefenderLicense, { constraints: false })
BitdefenderLicense.hasMany(Ticket, { constraints: false })
export default BitdefenderAlert
